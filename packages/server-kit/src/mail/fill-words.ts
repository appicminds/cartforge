/**
 * Fills {placeholders} in words a merchant wrote for an email (Reviews and Wishlist
 * editors). Unknown ones are left as typed, so a typo shows in the preview. A missing
 * first name reads "there" ("Hi there,").
 */
export function fillWords(text: string, vars: Record<string, string | undefined>): string {
  return text
    .replace(/\{(\w+)\}/g, (all, k: string) => {
      if (k === "first_name") return vars.first_name?.trim() || "there";
      const v = vars[k];
      return v === undefined ? all : v;
    })
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
