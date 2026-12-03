import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

/** Private, loopback, link-local and other non-public addresses (no fetching the server's own network). */
export function isPublicAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPublicAddress(v6.slice(7));
  return !(
    v6 === "::" ||
    v6 === "::1" ||
    v6.startsWith("fc") ||
    v6.startsWith("fd") ||
    v6.startsWith("fe80")
  );
}

export class ImageFetchError extends Error {}

/**
 * Downloads a product picture from a link in an import file. Only public http(s)
 * addresses, at most 15 MB, 20 seconds and 3 redirects (each one checked again).
 */
export async function fetchImage(url: string): Promise<{ buffer: Buffer; name: string }> {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    let u: URL;
    try {
      u = new URL(current);
    } catch {
      throw new ImageFetchError("isn't a valid link");
    }
    if (u.protocol !== "https:" && u.protocol !== "http:")
      throw new ImageFetchError("must start with http or https");
    const host = u.hostname.replace(/^\[|\]$/g, "");
    const addrs = isIP(host)
      ? [{ address: host }]
      : await lookup(host, { all: true }).catch(() => []);
    if (!addrs.length) throw new ImageFetchError("couldn't be reached");
    if (addrs.some((a) => !isPublicAddress(a.address)))
      throw new ImageFetchError("points to a private address");
    const res = await fetch(u, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "ShopsYard-Importer/1.0", accept: "image/*" },
    }).catch(() => {
      throw new ImageFetchError("couldn't be downloaded");
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location")!, u).toString();
      continue;
    }
    if (!res.ok) throw new ImageFetchError(`couldn't be downloaded (${res.status})`);
    const type = res.headers.get("content-type") ?? "";
    if (type && !type.startsWith("image/") && !type.startsWith("application/octet-stream"))
      throw new ImageFetchError("isn't an image");
    if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES)
      throw new ImageFetchError("is larger than 15 MB");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new ImageFetchError("is larger than 15 MB");
      chunks.push(Buffer.from(chunk));
    }
    const name = decodeURIComponent(u.pathname.split("/").pop() || "image").slice(0, 100);
    return { buffer: Buffer.concat(chunks), name };
  }
  throw new ImageFetchError("redirects too many times");
}
