const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The labels that hold the typed text, closest first: the exact one, then those that start with it. */
export function matchingLabels(typed: string, allLabels: readonly string[], chosen: readonly string[]): string[] {
  const query = typed.trim().toLowerCase();
  if (!query) return [];
  const rank = (label: string) => (same(label, query) ? 0 : label.toLowerCase().startsWith(query) ? 1 : 2);
  return allLabels
    .filter((label) => label.toLowerCase().includes(query) && !chosen.includes(label))
    .sort((a, b) => rank(a) - rank(b));
}

/** The labels a comma-separated text would create, or nothing when each one exists already. */
export function newLabels(typed: string, allLabels: readonly string[], chosen: readonly string[]): string[] {
  const names = typed
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.every((name) => [...allLabels, ...chosen].some((label) => same(label, name)))) return [];
  const known = names.map((name) => allLabels.find((label) => same(label, name)) ?? name);
  return [...new Set(known)].filter((name) => !chosen.some((label) => same(label, name)));
}

/** The chosen labels with the typed ones added, or nothing while one of those doesn't exist yet. */
export function withTypedLabels(typed: string, allLabels: readonly string[], chosen: readonly string[]) {
  const added = newLabels(typed, [], chosen).map((name) => allLabels.find((label) => same(label, name)));
  return added.every((label) => label !== undefined) ? [...new Set([...chosen, ...added])] : undefined;
}
