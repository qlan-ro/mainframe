import type { ReactNode } from 'react';
import { useOpenFile } from '../chat-tool-context';
import { isTouchTranscript } from '../../transcript-density';

const location = /(?<=^|[\s("'’\[])([\w./@+-]+\.(?=[\d-]*[a-z_])[\w-]+):([1-9]\d{0,8})(?::([1-9]\d{0,8}))?(?!\d)/giu;

export function OutputLocations({ text, fallback }: { text: string; fallback?: ReactNode }) {
  if (isTouchTranscript()) return fallback ?? text;
  const nodes: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(location)) {
    const [label, path, line, column] = match;
    nodes.push(text.slice(start, match.index));
    nodes.push(
      <LocationLink key={match.index} label={label!} path={path!} line={Number(line)} column={Number(column ?? 1)} />,
    );
    start = match.index + label.length;
  }
  return start ? [...nodes, text.slice(start)] : (fallback ?? text);
}

function LocationLink({ label, path, line, column }: { label: string; path: string; line: number; column: number }) {
  const { openFile } = useOpenFile();
  return (
    <a
      href="#"
      data-testid="chat-output-location"
      className="text-primary underline focus-visible:focus-line-inset"
      onClick={(event) => {
        event.preventDefault();
        openFile(path, { line: line - 1, character: column - 1 });
      }}
    >
      {label}
    </a>
  );
}
