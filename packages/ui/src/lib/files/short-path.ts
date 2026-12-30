/** `path` as people write it, with ~ for their home folder. */
export function shortPath(path: string, home?: string): string {
  if (!home || (path !== home && !path.startsWith(home + '/'))) return path;
  return '~' + path.slice(home.length);
}
