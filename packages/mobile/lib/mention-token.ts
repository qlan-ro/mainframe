/**
 * `@` mention spelling shared by the composer's picker and the send path.
 *
 * A path containing whitespace is quoted, `@"my dir/a b.ts"` — the Claude CLI's
 * form, which the daemon also accepts. Unquoted `@path` keeps working.
 */

/** An in-progress `@` token at the end of the draft; an open quote stays alive across spaces. */
const TRIGGER_RE = /(?:^|\s)@("[^"\n]*|\S*)$/;

/** The picker query for a draft ending in an `@` token, or null. */
export function matchAtTrigger(text: string): string | null {
  const match = TRIGGER_RE.exec(text);
  if (!match) return null;
  const raw = match[1]!;
  return raw.startsWith('"') ? raw.slice(1) : raw;
}

/** `@path`, or `@"path"` when the path has whitespace. */
export function formatFileMention(path: string): string {
  return /\s/u.test(path) ? `@"${path}"` : `@${path}`;
}

/** Swaps the draft's trailing `@` token for `token` plus a separating space. */
export function replaceAtTrigger(text: string, token: string): string {
  return text.replace(TRIGGER_RE, (match) => `${match.startsWith('@') ? '' : match[0]}${token} `);
}

export interface ParsedMention {
  kind: 'file' | 'agent';
  name: string;
  path?: string;
}

const MENTION_RE = /(?:^|\s)@(?:"([^"\n]+)"|(\S+))/g;

/** The file and agent mentions in a sent message, in order. Session references are not mentions. */
export function extractMentions(content: string): ParsedMention[] {
  const mentions: ParsedMention[] = [];
  for (const m of content.matchAll(MENTION_RE)) {
    const quoted = m[1];
    const bare = m[2];
    if (quoted !== undefined) {
      mentions.push({ kind: 'file', name: quoted.split('/').pop() ?? quoted, path: quoted });
      continue;
    }
    if (!bare || bare.startsWith('session[')) continue;
    const cleaned = bare.replace(/[,;:!?)]+$/, '');
    if (!cleaned) continue;
    if (cleaned.includes('/') || cleaned.includes('.')) {
      mentions.push({ kind: 'file', name: cleaned.split('/').pop() ?? cleaned, path: cleaned });
    } else {
      mentions.push({ kind: 'agent', name: cleaned });
    }
  }
  return mentions;
}
