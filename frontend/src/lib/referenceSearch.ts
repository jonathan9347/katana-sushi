export function normalizeReferenceSearch(value: string) {
  return value.normalize("NFKC").toUpperCase().replace(/[-\s]/g, "");
}

export function matchesReferenceSearch(
  references: string | null | undefined | readonly (string | null | undefined)[],
  search: string
) {
  const normalizedSearch = normalizeReferenceSearch(search);
  if (!normalizedSearch) return false;

  const values = Array.isArray(references) ? references : [references];
  return values.some((reference) =>
    typeof reference === "string" && normalizeReferenceSearch(reference).includes(normalizedSearch)
  );
}
