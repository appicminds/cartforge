import { POS_DEVICE_HEADER } from "@cartforge/types";

/**
 * Talks to the ShopsYard API from the register. Same origin (/api/v1 next to /pos),
 * never with cookies: the device token is the only credential.
 */
export const API_BASE = "/api/v1/pos/device";

/** This build of the register app; shown in the admin's register health (POS-3). */
export const APP_VERSION = "pos-3";

/** Events waiting on this device, sent with every request so the admin can see it. */
let pendingForServer: number | null = null;
export function reportPending(n: number) {
  pendingForServer = n;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
    readonly fields: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
  /** The server no longer accepts this device (revoked, register archived…). */
  get unauthorized() {
    return this.status === 401;
  }
}

/** No answer at all: offline, or the server is unreachable. */
export class OfflineError extends Error {}

export async function deviceFetch<T>(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; token?: string; timeoutMs?: number } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.token) {
    headers[POS_DEVICE_HEADER] = init.token;
    headers["X-Pos-App-Version"] = APP_VERSION;
    if (pendingForServer !== null) headers["X-Pos-Pending"] = String(pendingForServer);
  }
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs ?? 20_000),
    });
  } catch {
    throw new OfflineError("No connection");
  }
  if (res.status >= 500 || res.status === 0) throw new OfflineError(`Server error ${res.status}`);
  const body = (await res.json().catch(() => null)) as {
    data?: T;
    error?: { code: string; message: string; fields?: { path: string; message: string }[] };
  } | null;
  if (!res.ok) {
    throw new ApiError(
      body?.error?.message ?? `Request failed (${res.status})`,
      res.status,
      body?.error?.code ?? null,
      body?.error?.fields ?? [],
    );
  }
  return body?.data as T;
}
