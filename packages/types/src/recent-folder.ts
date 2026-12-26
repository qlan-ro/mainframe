/** A folder a session ran in, from this worker's chats and the providers' own histories. */
export interface RecentFolder {
  path: string;
  /** ISO time a session last ran there. */
  lastUsedAt: string;
}

/** `GET /api/filesystem/recent-folders`, newest first. Only the worker's own computer may ask; others get 403. */
export interface RecentFoldersResponse {
  folders: RecentFolder[];
}
