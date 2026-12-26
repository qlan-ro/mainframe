/**
 * The stored form of an unsent message. Its files' bytes stay out: they fill the storage. Uploaded ones are
 * named by the daemon's ids, and those a restart loses are named to the person.
 */
import type { SubmittedDraft, UnsentMessage } from './unsent-store';

/** Without its files, what was written still stands. The ones the daemon has are loaded from there. */
function storedDraft({ draft, setup }: UnsentMessage, uploaded: boolean): SubmittedDraft | undefined {
  if (!draft) return undefined;
  const items = draft.items.filter((item) => item.kind !== 'capture');
  const hadFiles = draft.attachments.length > 0 || items.length < draft.items.length;
  const text = [draft.text, setup?.task?.prompt].filter(Boolean).join('\n\n');
  return { ...draft, text, items, attachments: [], ...(uploaded && hadFiles && { uploaded }) };
}

/** The entry as it is written down: a failed one that has a session to come back to. */
export function written(entry: UnsentMessage): UnsentMessage[] {
  if (!entry.failure || !entry.message || entry.inTranscript || entry.temporary) return [];
  const { setup: _, ...rest } = entry;
  const { attachments = [], error: _error, ...message } = entry.message;
  const uploaded = (message.attachmentIds?.length ?? 0) > 0;
  const lostFiles = uploaded || attachments.length === 0 ? entry.lostFiles : attachments.map(({ name }) => name);
  return [{ ...rest, draft: storedDraft(entry, uploaded), message, ...(lostFiles && { lostFiles }) }];
}

export type StoredEntry = UnsentMessage & { readonly sources?: readonly string[] };

/** About a fifth of what the storage takes: past it the message itself might not be written down. */
const MAX_SOURCES = 1_000_000;

/** Holds the text of each commented file once. One that is too long stays out, and its comments keep only their lines. */
export function packed(entry: UnsentMessage): StoredEntry {
  if (!entry.draft) return entry;
  const sources: string[] = [];
  let room = MAX_SOURCES;
  const items = entry.draft.items.map((item) => {
    if (item.kind !== 'code' || !item.anchor) return item;
    const { source } = item.anchor;
    if (!sources.includes(source)) {
      if (source.length > room) return { ...item, anchor: undefined };
      room -= source.length;
      sources.push(source);
    }
    return { ...item, anchor: { ...item.anchor, source: String(sources.indexOf(source)) } };
  });
  return { ...entry, draft: { ...entry.draft, items }, sources };
}

export function unpacked({ sources = [], ...entry }: StoredEntry): UnsentMessage {
  if (!entry.draft) return entry;
  const items = entry.draft.items.map((item) => {
    if (item.kind !== 'code' || !item.anchor) return item;
    const source = sources[Number(item.anchor.source)];
    return { ...item, anchor: source === undefined ? undefined : { ...item.anchor, source } };
  });
  return { ...entry, draft: { ...entry.draft, items } };
}

/** What the storage holds, with this window's own copies, which still have their files. */
export function merged(stored: readonly UnsentMessage[], current: readonly UnsentMessage[]): readonly UnsentMessage[] {
  const ids = new Set(stored.map(({ id }) => id));
  // Written down before and gone from the storage: another window sent, edited or removed it.
  const kept = current.filter((entry) => ids.has(entry.id) || written(entry).length === 0);
  const own = new Set(kept.map(({ id }) => id));
  const added = stored.filter(({ id }) => !own.has(id));
  return kept.length === current.length && added.length === 0 ? current : [...added, ...kept];
}

/** One the app left on its way. Once its chat shows the message, it is settled like any other. */
export function afterRestart(entry: UnsentMessage): UnsentMessage {
  if (entry.failure) return entry;
  const delivery = entry.prompted || entry.previousDeliveryUnknown ? 'unknown' : 'none';
  return { ...entry, failure: { reason: 'Mainframe closed before it was confirmed.', delivery } };
}
