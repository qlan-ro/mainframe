/** Names the folder a read answers for. A relative path from one place opens another file in the next. */
export function placeKey(
  port: number,
  projectId: string | null | undefined,
  chatId: string | undefined,
  draftFolder: string | undefined,
): string {
  return JSON.stringify([port, projectId, chatId, draftFolder]);
}
