/** Records written while a quote stood in the text: each quote with the words under it, and the text around them. */
import type { DraftQuote } from '../composer/draft-content/draft-content-store';
import type { StoredRecord } from './comment-sources';

type Origin = Pick<DraftQuote, 'source' | 'markdown'>;

interface OldComposition {
  committed?: readonly ({ id: string; quote: string | null; text: string } & Origin)[];
  liveQuote?: ({ id: string; text: string } & Origin) | null;
}

const card = (id: string, quote: string, note: string, { source, markdown }: Origin): DraftQuote => ({
  ...{ kind: 'quote', id, quote, note },
  ...(source && { source }),
  ...(markdown && { markdown }),
});

export function upgraded(record: StoredRecord): StoredRecord {
  const { draft } = record;
  if (!draft || !('composition' in draft)) return record;
  const { composition, ...rest } = draft as typeof draft & { composition?: OldComposition };
  const { committed = [], liveQuote } = composition ?? {};
  const quotes = committed.flatMap(({ id, quote, text, ...origin }) =>
    quote == null ? [] : [card(id, quote, text, origin)],
  );
  if (liveQuote) quotes.push(card(liveQuote.id, liveQuote.text, '', liveQuote));
  const loose = committed.flatMap(({ quote, text }) => (quote == null && text.trim() ? [text] : []));
  const text = [...loose, rest.text].filter(Boolean).join('\n\n');
  return { ...record, draft: { ...rest, text, items: [...quotes, ...rest.items] } };
}
