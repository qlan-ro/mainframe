export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
}

/** Original base64 pixels, or empty data with a daemon-relative URI for deferred loading. */
export interface ToolResultImage {
  mediaType: string;
  data: string;
  uri?: string;
}
