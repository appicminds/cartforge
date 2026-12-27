import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import { pipeline } from "node:stream";
import { Logger } from "@nestjs/common";
import { ERROR_CODES, HEADERS, type ApiErrorBody } from "@cartforge/types";
import { genRequestId } from "../common/request-id";
import type { AppMode, ExternalApp } from "./app-mode";
import { matchesPrefixes } from "./store-app-modules";

type Req = IncomingMessage & { id?: unknown; ip?: string };
type Next = (err?: unknown) => void;
export type Middleware = (req: Req, res: ServerResponse, next: Next) => void;

/** How long an app's container has to start answering before the caller gets a 504. */
export const FORWARD_TIMEOUT_MS = 15_000;
/** Once it answers, how long the response may stall (a big CSV export streams for a while). */
const FORWARD_IDLE_MS = 60_000;

// Headers that belong to one connection, never passed on (RFC 9110 §7.6.1).
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

const logger = new Logger("AppForward");

function requestId(req: Req, res: ServerResponse): string {
  req.id ??= genRequestId(req, res);
  return String(req.id);
}

/** An error in the API's usual shape: { error: { code, message }, request_id }. */
function sendError(
  req: Req,
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const body: ApiErrorBody = { error: { code, message }, request_id: requestId(req, res) };
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(text));
  res.setHeader("Cache-Control", "no-store");
  res.end(text);
}

function passOn(headers: IncomingMessage["headers"]): http.OutgoingHttpHeaders {
  const listed = String(headers.connection ?? "")
    .split(",")
    .map((t) => t.trim().toLowerCase());
  const out: http.OutgoingHttpHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined || HOP_BY_HOP.has(k) || listed.includes(k)) continue;
    out[k] = v;
  }
  return out;
}

const agents = {
  "http:": new http.Agent({ keepAlive: true, maxSockets: 128 }),
  "https:": new https.Agent({ keepAlive: true, maxSockets: 128 }),
};

/**
 * Sends one request to an app's container and streams its answer back: same method, path,
 * query, body and headers (cookies, X-CSRF-Token, X-Store-Id, X-Shopper-IP…). X-Forwarded-For
 * becomes the client IP this API worked out, so the app (which trusts one proxy hop, like this
 * API) sees the same `req.ip`; X-Request-Id carries this request's id, so both logs share it.
 * If the container is down or slow, the caller gets the API's usual error shape (503 / 504).
 */
export function forward(app: ExternalApp, req: Req, res: ServerResponse): void {
  const id = requestId(req, res);
  const target = new URL(app.url);
  const headers = passOn(req.headers);
  headers["x-forwarded-for"] = req.ip ?? req.socket.remoteAddress ?? "";
  headers[HEADERS.REQUEST_ID] = id;
  const started = Date.now();
  const log = { request_id: id, app: app.key, method: req.method, url: req.url };
  let timedOut = false;

  const upstream = (target.protocol === "https:" ? https : http).request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || undefined,
      method: req.method,
      // The path only, never a URL: a request for "//other.host/…" can't change the target.
      path: req.url,
      headers,
      agent: agents[target.protocol as keyof typeof agents],
    },
    (answer) => {
      clearTimeout(timer);
      const out: Record<string, string | string[]> = {};
      for (const [k, v] of Object.entries(answer.headers)) {
        if (v !== undefined && !HOP_BY_HOP.has(k)) out[k] = v;
      }
      res.writeHead(answer.statusCode ?? 502, out);
      pipeline(answer, res, (err) => {
        if (err) logger.warn({ ...log, err: err.message }, "forwarded response cut off");
      });
      res.on("finish", () =>
        logger.log(
          { ...log, status: answer.statusCode, response_time: Date.now() - started },
          "request forwarded",
        ),
      );
    },
  );
  const timer = setTimeout(() => {
    timedOut = true;
    upstream.destroy(new Error("timeout"));
  }, FORWARD_TIMEOUT_MS);
  upstream.setTimeout(FORWARD_IDLE_MS, () => upstream.destroy(new Error("idle")));
  upstream.on("error", (err: NodeJS.ErrnoException) => {
    clearTimeout(timer);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    logger.warn({ ...log, err: err.code ?? err.message }, `app "${app.key}" did not answer`);
    if (timedOut) {
      sendError(
        req,
        res,
        504,
        ERROR_CODES.APP_UNAVAILABLE,
        "This app took too long to answer. Please try again.",
      );
    } else {
      sendError(
        req,
        res,
        503,
        ERROR_CODES.APP_UNAVAILABLE,
        "This app isn't available right now. Please try again in a minute.",
      );
    }
  });
  // The caller went away: stop the app's work on it too.
  res.on("close", () => {
    clearTimeout(timer);
    if (!res.writableFinished) upstream.destroy();
  });
  pipeline(req, upstream, () => {
    // Errors surface on `upstream` (handled above).
  });
}

/**
 * The first middleware of the API, before helmet, CORS and the body parsers, so a forwarded
 * request's body is passed on untouched (JSON, uploads) and the app answers it exactly as the
 * API would have. Nothing is installed in mode `all`.
 * - `main`: an external app's routes go to its container; everything else carries on here.
 * - `only`: just the app's routes and /health answer; every other route (the main system's,
 *   other apps', the scheduler's internal/cron jobs) is a 404 here.
 */
export function appRouting(mode: AppMode): Middleware | null {
  if (mode.kind === "main") {
    return (req, res, next) => {
      const app = mode.external.find((a) => matchesPrefixes(req.url ?? "", a.prefixes));
      if (!app) return next();
      forward(app, req, res);
    };
  }
  if (mode.kind === "only") {
    const allowed = [...mode.prefixes, "health"];
    return (req, res, next) => {
      if (matchesPrefixes(req.url ?? "", allowed)) return next();
      const path = (req.url ?? "").split("?")[0];
      sendError(req, res, 404, ERROR_CODES.NOT_FOUND, `Cannot ${req.method} ${path}`);
    };
  }
  return null;
}
