/** KB below 1 MB, without a trailing ".0"; MB with one decimal from there. */
export function formatBytes(bytes: number): string {
  const MB = 1024 * 1024;
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
}
