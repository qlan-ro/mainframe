/**
 * The stored form of an unsent message. Its files' bytes stay out: they fill the storage. Uploaded ones are
 * named by the daemon's ids, and those a restart loses are named to the person.
 */
import type { SubmittedDraft, UnsentMessage } from './unsent-store';

/** Without its files, what was written still stands; with files or captures the daemon has, `message` tells more. */
function storedDraft({ draft, setup }: UnsentMessage, uploaded: boolean): SubmittedDraft | undefined {
  if (!draft) return undefined;
  const items = draft.items.filter((item) => item.kind !== 'capture');
  if (uploaded && (draft.attachments.length > 0 || items.length < draft.items.length)) return undefined;
  const text = [draft.text, setup?.task?.prompt].filter(Boolean).join('\n\n');
  return { ...draft, text, items, attachments: [] };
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
