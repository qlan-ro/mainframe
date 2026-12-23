/** An ID as one path segment. A dot segment would name another resource. */
export function cloudId(id: string): string {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}
