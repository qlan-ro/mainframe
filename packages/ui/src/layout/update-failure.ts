/** The texts of the updater plugin, its HTTP client and the operating system, by what they mean to a person. */
const REASONS: [RegExp, string][] = [
  [/stopped making progress/i, 'the download stopped'],
  [/error sending request|timed out|dns|network|connection/i, 'no connection'],
  [/response body/i, 'the connection was lost'],
  [/no space left/i, 'the disk is full'],
  [/permission denied|not permitted|read-only|authentication failed/i, 'needs an administrator'],
  [/signature/i, 'the download is damaged'],
  [/release json|status/i, 'the update server has a problem'],
];

export function updateFailure(message: string): string {
  return 'Failed: ' + (REASONS.find(([text]) => text.test(message))?.[1] ?? 'something went wrong');
}
