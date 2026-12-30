import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';
import { rangeAt, TextHits } from '@/features/chat/find/text-hits';

const ALL = 'mf-document-match';
const CURRENT = 'mf-document-active';

function rangesOf(root: HTMLElement, query: string): Range[] {
  const hits = new TextHits(root.textContent ?? '', query);
  return Array.from({ length: hits.count() }, (_, index) => rangeAt(root, hits.at(index)!)).filter(
    (range) => range !== undefined,
  );
}

function clear() {
  CSS.highlights?.delete(ALL);
  CSS.highlights?.delete(CURRENT);
}

/** Marks a query in a document that is drawn, one match at a time in front. `text` says when it was drawn again. */
export function useDocumentFind(root: RefObject<HTMLElement | null>, query: string, text: string) {
  const [place, setPlace] = useState({ query, index: 0 });
  const [count, setCount] = useState(0);
  const index = place.query === query ? place.index : 0;
  useLayoutEffect(() => {
    clear();
    const ranges = query && root.current ? rangesOf(root.current, query) : [];
    setCount(ranges.length);
    const current = ranges[index];
    if (!current || !CSS.highlights) return undefined;
    CSS.highlights.set(ALL, new Highlight(...ranges));
    CSS.highlights.set(CURRENT, new Highlight(current));
    current.startContainer.parentElement?.scrollIntoView({ block: 'nearest' });
    return clear;
  }, [root, query, index, text]);
  const onStep = useCallback(
    (step: 1 | -1) => count > 0 && setPlace({ query, index: (index + step + count) % count }),
    [query, index, count],
  );
  return { onStep, found: count ? `${index + 1} of ${count}` : 'Nothing found' };
}
