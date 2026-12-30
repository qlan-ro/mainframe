const SHELLS = new Set(['bash', 'sh', 'shell', 'zsh', 'fish', 'console', 'terminal', 'shellsession', 'shell-session']);

/**
 * The one command a fence holds, as a line to type; null for anything else. Typing a line
 * break or another control character would run something, so a fence with more than one
 * command has none.
 */
export function shellCommand(code: string, language: string | undefined): string | null {
  if (!language || !SHELLS.has(language.toLowerCase())) return null;
  const lines = code
    .replace(/\\\r?\n\s*/g, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  if (lines.length !== 1) return null;
  const command = lines[0]!.replace(/^\$\s+/, '');
  return /\p{Cc}/u.test(command) ? null : command;
}
