export function normalizeName(name: string): string {
  return name.toLowerCase().trim()
    .replace(/\p{P}/gu, ' ')
    .replace(/(?<![\p{L}\p{M}\p{N}])(?:ji|uncle|aunty|auntie|family|and|sahab|saheb|mr|mrs|shri|smt|wale|wala)(?![\p{L}\p{M}\p{N}])/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?<!\S)\p{L}(?: \p{L})+(?!\S)/gu, (initials) => initials.replaceAll(' ', ''));
}

export function matchesFamilyName(
  household: { displayName: string; aliases?: readonly (string | null)[] | null },
  normalizedQuery: string,
): boolean {
  return Boolean(normalizedQuery) && [household.displayName, ...(household.aliases ?? [])]
    .some((name) => normalizeName(name ?? '').includes(normalizedQuery));
}
