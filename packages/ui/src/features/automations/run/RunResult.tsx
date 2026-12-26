import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function RunResult({ lines, testId }: { lines: string[]; testId: string }) {
  const [all, setAll] = useState(false);
  const long = lines.length > 8 || lines.some((line) => line.length > 800);
  const shown = all ? lines : lines.slice(0, 8);
  return (
    <div
      data-testid={testId}
      className="my-1 rounded-md bg-muted/50 px-3 py-2 text-body whitespace-pre-wrap wrap-anywhere"
    >
      <ul>
        {shown.map((line, i) => (
          <li key={i}>{!all && line.length > 800 ? line.slice(0, 800) + '…' : line}</li>
        ))}
      </ul>
      {long && (
        <Button
          variant="ghost"
          size="xs"
          data-testid={`${testId}-more`}
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? 'Show less' : 'Show all'}
        </Button>
      )}
    </div>
  );
}
