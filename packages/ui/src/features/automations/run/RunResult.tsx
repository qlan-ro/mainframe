import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { StepResult } from '@qlan-ro/mainframe-client-core/automations/step-result';
import type { WholeResult } from './use-whole-results';

const LINES = 8;
const CHARS = 800;

interface Props extends Pick<StepResult, 'title' | 'lines' | 'cut'> {
  /** How fetching the whole of a cut result went. */
  whole?: WholeResult;
  load: () => void;
  testId: string;
}

const failureOf = ({ state, message }: WholeResult) =>
  state === 'failed' ? ['Couldn’t load this result', message].filter(Boolean).join(' · ') : undefined;

export function RunResult({ title, lines, cut = false, whole, load, testId }: Props) {
  const [all, setAll] = useState(false);
  const refused = whole?.state === 'refused';
  const long = cut ? !refused : lines.length > LINES || lines.some((line) => line.length > CHARS);
  const expanded = all && !cut;
  const shown = expanded ? lines : lines.slice(0, LINES);
  return (
    <div
      data-testid={testId}
      className="my-1 rounded-md bg-muted/50 px-3 py-2 text-body whitespace-pre-wrap wrap-anywhere"
    >
      {title && !refused && <p className="text-meta text-muted-foreground">{title}</p>}
      {refused ? (
        <p role="status">{whole.message}</p>
      ) : (
        <ul aria-label={title}>
          {shown.map((line, i) => (
            <li key={i}>{!expanded && line.length > CHARS ? line.slice(0, CHARS) + '…' : line}</li>
          ))}
        </ul>
      )}
      {long && (
        <Button
          variant="ghost"
          size="xs"
          data-testid={`${testId}-more`}
          aria-expanded={expanded}
          busy={whole?.state === 'loading'}
          error={whole && failureOf(whole)}
          onClick={() => {
            setAll(!expanded);
            if (cut) load();
          }}
        >
          {expanded ? 'Show less' : 'Show all'}
        </Button>
      )}
    </div>
  );
}
