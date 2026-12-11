/**
 * Content checks for reviews written by shoppers (docs/APPS.md §3.6). A review that
 * fails one is never rejected: it waits in Pending for the store to look at it.
 */

/** Web addresses: "https://…", "www.…", or a bare "name.com/…"-style domain. */
const LINK =
  /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]{2,}\.(?:com|net|org|info|biz|io|co|xyz|top|ru|cn|pk|in|shop|store|online|site|link|click)\b(?:\/\S*)?/gi;

/**
 * Words that hold a review for a look. Matched as whole words, case-insensitive, with
 * common letter swaps (0→o, 1→i, 3→e, 4→a, $→s, @→a) undone first.
 */
const BLOCKED = [
  "fuck",
  "fucking",
  "fucker",
  "shit",
  "bullshit",
  "bitch",
  "bastard",
  "asshole",
  "dick",
  "cunt",
  "whore",
  "slut",
  "motherfucker",
  "nigger",
  "faggot",
  "retard",
  "chutiya",
  "bhenchod",
  "madarchod",
  "harami",
  "kutta",
  "kutti",
  "gandu",
];
const WORDS = new RegExp(`\\b(?:${BLOCKED.join("|")})\\b`, "i");

const unswap = (s: string) =>
  s
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/\$/g, "s")
    .replace(/@/g, "a");

export type ReviewFlag = "links" | "language";

/** Why a review should wait for approval; empty when it may follow the auto-publish rule. */
export function reviewFlags(...texts: (string | null | undefined)[]): ReviewFlag[] {
  const text = texts.filter(Boolean).join("\n");
  const flags: ReviewFlag[] = [];
  if ((text.match(LINK) ?? []).length > 1) flags.push("links");
  if (WORDS.test(text) || WORDS.test(unswap(text))) flags.push("language");
  return flags;
}
