/** The log file comes with the daemon part. Until then a line goes to the terminal the app was started from. */
export function log(level: string, source: string, message: string, data?: unknown): void {
  process.stderr.write(`${JSON.stringify({ level, source, message, data })}\n`);
}
