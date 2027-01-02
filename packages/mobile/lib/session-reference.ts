/**
 * Chat ("session") references in the composer, mirroring the desktop's
 * `features/chat/session-references/*` and `markers/message-markers.ts`.
 *
 * The draft carries the bare label (`@Fix login bug`), so the composer reads
 * like its file mentions. At send the label becomes `@session[label]` and a
 * `Referenced session @session[label]: <transcript path>` line per reference is
 * prepended, which is what the agent reads. The transcript only ever shows the
 * draft spelling: reference lines are stripped and tokens collapse back to
 * `@label` (`displayUserText`).
 */

export const UNTITLED_SESSION_LABEL = 'Untitled session';

/** Everything kept as-is: letters, digits, spaces, and a small punctuation allowlist. */
const KEEP_RE = /[\p{L}\p{N} …,;!?'"()-]/u;

/** A title made safe to embed in a `[...]` token (sanitized, never escaped). */
export function sanitizeReferenceLabel(title: string | null | undefined): string {
  if (!title) return UNTITLED_SESSION_LABEL;
  const kept = Array.from(title, (ch) => (KEEP_RE.test(ch) ? ch : ' ')).join('');
  const collapsed = kept.replace(/\s+/g, ' ').trim();
  return collapsed.length > 0 ? collapsed : UNTITLED_SESSION_LABEL;
}

export function nextFreeLabel(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} (${n})`)) n += 1;
  return `${base} (${n})`;
}

/** A label may not be followed by an alphanumeric — `@Foobar` is not the label `Foo`. */
const LABEL_TAIL_RE = /[\p{L}\p{N}]/u;

interface SessionMentionMatch {
  /** Index of the `@`. */
  start: number;
  /** Index one past the label's last character. */
  end: number;
  label: string;
}

function matchesLabelAt(text: string, at: number, label: string): boolean {
  if (label === '' || !text.startsWith(label, at)) return false;
  const next = text[at + label.length];
  return next === undefined || !LABEL_TAIL_RE.test(next);
}

/** Every plain `@<label>` occurrence of a recorded label, longest label first, non-overlapping. */
function findSessionMentions(text: string, labels: readonly string[]): SessionMentionMatch[] {
  const ordered = [...labels].sort((a, b) => b.length - a.length);
  const found: SessionMentionMatch[] = [];
  let i = 0;
  while (i < text.length) {
    const atTokenStart = text[i] === '@' && (i === 0 || /\s/.test(text[i - 1]!));
    const label = atTokenStart ? ordered.find((l) => matchesLabelAt(text, i + 1, l)) : undefined;
    if (label === undefined) {
      i += 1;
      continue;
    }
    const end = i + 1 + label.length;
    found.push({ start: i, end, label });
    i = end;
  }
  return found;
}

/** Draft spelling → wire spelling. Only labels the draft recorded are recognized. */
export function expandSessionMentions(text: string, labels: readonly string[]): string {
  const mentions = findSessionMentions(text, labels);
  if (mentions.length === 0) return text;
  let out = '';
  let last = 0;
  for (const m of mentions) {
    out += `${text.slice(last, m.start)}@session[${m.label}]`;
    last = m.end;
  }
  return out + text.slice(last);
}

const SESSION_TOKEN_RE = /(^|\s)@session\[([^\]\n]*)\]/g;
const SESSION_REFERENCE_LINE_RE = /^Referenced session @session\[([^\]\n]*)\]: (\S.*)$/;

function collectSessionTokenLabels(text: string): string[] {
  const seen = new Set<string>();
  for (const match of text.matchAll(SESSION_TOKEN_RE)) seen.add(match[2]!);
  return Array.from(seen);
}

/** Places the reference block above the body — or below line 1 when the body is a slash command. */
export function prependSessionReferences(body: string, paths: ReadonlyMap<string, string>): string {
  const labels = collectSessionTokenLabels(body).filter((label) => paths.has(label));
  if (labels.length === 0) return body;

  const lines = labels.map((label) => `Referenced session @session[${label}]: ${paths.get(label)!}`).join('\n');

  if (!body.startsWith('/')) return `${lines}\n\n${body}`;
  const nl = body.indexOf('\n');
  // A leading `/` is the CLI's only slash-command signal — keep it on line 1.
  return nl === -1 ? `${body}\n\n${lines}` : `${body.slice(0, nl)}\n\n${lines}${body.slice(nl)}`;
}

/** Draft text to wire text: the chats of `refs` become `@session[label]`, with a line each for their transcript path. */
export function expandReferences(text: string, refs: Readonly<Record<string, string>> = {}): string {
  const used = Object.entries(refs).filter(([label]) => text.includes(`@${label}`));
  return prependSessionReferences(
    expandSessionMentions(
      text,
      used.map(([label]) => label),
    ),
    new Map(used),
  );
}

/**
 * Removes every block-initial run of reference lines (a run starting at line 0
 * or after a blank line) plus one adjacent blank line. A matching line after a
 * non-empty line is left alone, so unrelated reference-shaped prose survives.
 */
function stripReferenceLines(text: string): string {
  const source = text.split('\n');
  const kept: string[] = [];
  let changed = false;
  let i = 0;
  while (i < source.length) {
    const blockInitial = i === 0 || source[i - 1] === '';
    if (blockInitial && SESSION_REFERENCE_LINE_RE.test(source[i]!)) {
      let end = i;
      while (end < source.length && SESSION_REFERENCE_LINE_RE.test(source[end]!)) end += 1;
      changed = true;
      if (end < source.length && source[end] === '') {
        end += 1;
      } else if (kept.length > 0 && kept[kept.length - 1] === '') {
        kept.pop();
      }
      i = end;
      continue;
    }
    kept.push(source[i]!);
    i += 1;
  }
  return changed ? kept.join('\n') : text;
}

/** What the reader sees of a user turn: reference lines gone, `@session[x]` back to `@x`. */
export function displayUserText(text: string): string {
  if (!text.includes('@session[')) return text;
  return stripReferenceLines(text).replace(SESSION_TOKEN_RE, (_m, lead: string, label: string) => `${lead}@${label}`);
}
