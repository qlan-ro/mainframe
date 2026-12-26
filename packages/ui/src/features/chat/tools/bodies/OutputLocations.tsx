import type { ReactNode } from 'react';
import { useOpenFile } from '../chat-tool-context';
import { isTouchTranscript } from '../../transcript-density';

const location = /(?<=^|[\s("'’\[])([\w./@+-]+\.[\w-]+):([1-9]\d{0,8})(?::([1-9]\d{0,8}))?(?!\d)/gu;

export function OutputLocations({ text, fallback }: { text: string; fallback?: ReactNode }) {
  const { openFile } = useOpenFile();
  if (isTouchTranscript()) return fallback ?? text;
  const nodes: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(location)) {
    const [label, path, line, column] = match;
    nodes.push(text.slice(start, match.index));
    nodes.push(
      <a
        key={match.index}
        href="#"
        className="text-primary underline focus-visible:focus-line-inset"
        onClick={(event) => {
          event.preventDefault();
          openFile(path!, { line: Number(line) - 1, character: Number(column ?? 1) - 1 });
        }}
      >
        {label}
      </a>,
    );
    start = match.index + label.length;
  }
  return start ? [...nodes, text.slice(start)] : (fallback ?? text);
}
