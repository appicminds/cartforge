import { describe, expect, it } from "vitest";
import { reviewFlags } from "./review-checks";

describe("reviewFlags", () => {
  it("passes ordinary reviews", () => {
    expect(reviewFlags(["Lovely lamp", "Warm light. Bought a second one for my mum."])).toEqual([]);
    expect(reviewFlags(["Great", "See their site www.example.com for care tips"])).toEqual([]);
    // Words that merely contain a blocked one.
    expect(reviewFlags(["Classic", "Scunthorpe shipping, dickens of a box, shitake"])).toEqual([]);
  });

  it("holds more than one link", () => {
    expect(reviewFlags(["Deals", "https://a.example and https://b.example"])).toEqual(["links"]);
    expect(reviewFlags([null, "visit cheap-pills.xyz or bestdeals.shop/now"])).toEqual(["links"]);
  });

  it("holds bad language, also with swapped letters", () => {
    expect(reviewFlags(["This is SHIT", ""])).toEqual(["language"]);
    expect(reviewFlags(["", "what a b1tch of a product"])).toEqual(["language"]);
    expect(reviewFlags(["", "bilkul chutiya cheez"])).toEqual(["language"]);
  });

  it("holds the store's own words, as whole words in any case", () => {
    const own = ["competitor", "Brand X", "a.b"];
    expect(reviewFlags(["Try COMPETITOR instead", ""], own)).toEqual(["store_words"]);
    expect(reviewFlags(["", "better than brand x"], own)).toEqual(["store_words"]);
    expect(reviewFlags(["", "competitors are fine; aXb"], own)).toEqual([]);
    expect(reviewFlags(["", "nothing here"], ["  "])).toEqual([]);
  });
});
