/** The last part of a folder's path, on any worker's system. */
export function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** The folder a path is in. */
export function folderParent(path: string): string {
  return path.replace(/[\\/]+$/, '').replace(/[\\/]+[^\\/]*$/, '') || '/';
}
