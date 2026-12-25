import { describe, expect, it } from "vitest";
import { reviewerName } from "./reviews";

describe("reviewerName", () => {
  it("shows the full name, first name and initial, or initials", () => {
    expect(reviewerName("Maya  Lopez", "full")).toBe("Maya Lopez");
    expect(reviewerName("Maya Ana Lopez", "first_initial")).toBe("Maya L.");
    expect(reviewerName("maya lopez", "initials")).toBe("M. L.");
  });
  it("keeps a single name and handles accents and empty names", () => {
    expect(reviewerName("Maya", "first_initial")).toBe("Maya");
    expect(reviewerName("Émile Zola", "initials")).toBe("É. Z.");
    expect(reviewerName("  ", "initials")).toBe("  ");
  });
});
