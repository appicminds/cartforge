import { readEmailTrackToken } from "../src/reviews/review-email-tracking";
import { reviewRequestToken } from "../src/reviews/review-token";

/**
 * The write-a-review token behind a review request email's button. The button goes
 * through the click-tracking link (`/e/c/<token>`), which leads to that request's page.
 */
export function reviewTokenIn(text: string): string | undefined {
  const direct = /\/reviews\/write\/([\w-]+\.[\w-]+)/.exec(text)?.[1];
  if (direct) return direct;
  const tracked = /\/e\/c\/([\w-]+\.[\w-]+)/.exec(text)?.[1];
  if (!tracked) return undefined;
  const secret = process.env.SESSION_SECRET!;
  const t = readEmailTrackToken(secret, tracked);
  return t ? reviewRequestToken(secret, t.requestId) : undefined;
}
