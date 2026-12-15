import { expect, test } from "@playwright/test";
import { matchesReferenceSearch, normalizeReferenceSearch } from "../src/lib/referenceSearch";

test("reference searches ignore case, dashes, and whitespace for new and legacy IDs", () => {
  const references = [
    "T261211-042",
    "KTN-20261211-FF770F86C5E24ACB9C6174161F7C19C8"
  ];

  expect(normalizeReferenceSearch(" t 261211 - 042 ")).toBe("T261211042");
  expect(matchesReferenceSearch(references, "t261211042")).toBe(true);
  expect(matchesReferenceSearch(references, " fF770 ")).toBe(true);
  expect(matchesReferenceSearch(references, "c8")).toBe(true);
  expect(matchesReferenceSearch(references, "not-a-reference")).toBe(false);
});
