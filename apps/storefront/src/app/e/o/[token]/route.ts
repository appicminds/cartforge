import { emailEvent } from "@/lib/email-events";

/** A transparent 1×1 GIF. */
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** The open pixel in review request emails: records the open, always answers the image. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  await emailEvent((await params).token.replace(/\.gif$/, ""), "open");
  return new Response(GIF, {
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "private, no-store, max-age=0",
      "X-Robots-Tag": "noindex",
    },
  });
}
