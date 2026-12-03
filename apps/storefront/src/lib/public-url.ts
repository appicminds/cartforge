/**
 * The address a shopper actually used, for redirects. Behind a reverse proxy
 * (Caddy on the server) Next.js sees its own internal address, e.g.
 * http://localhost:3100. Setting only `host` keeps that internal port, so a
 * redirect would send the browser to https://shop.example:3100/, which nothing
 * answers. The public host (and its port, if it has one) and protocol replace
 * the internal ones.
 */
export function publicUrl(internal: URL, publicHost: string, forwardedProto?: string | null): URL {
  const url = new URL(internal.toString());
  if (publicHost) {
    const [hostname, port = ""] = publicHost.split(/:(?=\d+$)/);
    url.hostname = hostname!;
    url.port = port;
  }
  const proto = forwardedProto?.split(",")[0]?.trim();
  if (proto === "http" || proto === "https") url.protocol = `${proto}:`;
  return url;
}
