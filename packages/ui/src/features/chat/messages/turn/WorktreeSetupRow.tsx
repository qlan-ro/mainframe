/** Under the message that waits for its new worktree: how far the commands are, and the way past them. */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '@/components/ui/code-block';
import { TraceLine, TraceTitle } from '@/components/ui/trace';
import { retryWorktreeSetup, startWithoutSetup } from '@/lib/api/worktree-setup';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { formatElapsedSeconds } from '../../format-duration';
import { useRunElapsed } from '../../thread/use-run-elapsed';
import { RowGlyph } from './RowGlyph';
import type { WaitingSetup } from './use-worktree-setup';

function OutputBox({ output, exit }: { output: string; exit?: string }) {
  return (
    <CodeBlock size="sm" variant="terminal" className="ml-6 w-auto">
      <CodeBlockContent role="region" aria-label="Setup output" data-testid="chat-worktree-setup-output" wrap>
        <div className="flex max-h-48 flex-col-reverse overflow-y-auto">
          <div>
            {output.split('\n').map((line, index) => (
              <CodeBlockLine key={index}>
                {line.startsWith('$ ') ? (
                  <>
                    <span className="text-muted-foreground">$ </span>
                    {line.slice(2)}
                  </>
                ) : (
                  line
                )}
              </CodeBlockLine>
            ))}
            {exit && <CodeBlockLine className="text-fail">{exit}</CodeBlockLine>}
          </div>
        </div>
      </CodeBlockContent>
    </CodeBlock>
  );
}

/** Runs one of the row's calls. The row changes when the worker says so. */
function useAsk() {
  const [asking, setAsking] = useState(false);
  const ask = async (call: () => Promise<void>) => {
    setAsking(true);
    try {
      await call();
    } catch (error) {
      console.warn('[chat] worktree setup call failed', error);
      mfToast.error('The worker didn’t take that', { description: errorMessage(error) });
    }
    setAsking(false);
  };
  return { asking, ask };
}

function RunningSetup({ setup, chatId, port }: WaitingSetup) {
  const { asking, ask } = useAsk();
  const seconds = useRunElapsed(true, setup.startedAt);
  return (
    <>
      <div className="flex min-h-7 items-center gap-2 text-sm">
        <TraceLine role="status" status="running" statusLabel="" className="min-w-0">
          <TraceTitle className="font-medium text-(--mf-tr-ink)">Setting up the worktree</TraceTitle>
        </TraceLine>
        {!!seconds && (
          <span aria-hidden className="text-muted-foreground tabular-nums">
            {formatElapsedSeconds(seconds)}
          </span>
        )}
        <Button
          variant="link"
          className="ml-auto h-7 shrink-0 px-0"
          data-testid="chat-worktree-setup-start-now"
          disabled={asking}
          onClick={() => void ask(() => startWithoutSetup(port, chatId))}
        >
          Start now
        </Button>
      </div>
      <OutputBox output={setup.output} />
    </>
  );
}

function FailedSetup({ setup, chatId, port }: WaitingSetup) {
  const { asking, ask } = useAsk();
  const [open, setOpen] = useState(true);
  const exit = setup.exitCode === undefined ? undefined : `exit ${setup.exitCode}`;
  return (
    <>
      <button
        type="button"
        data-testid="chat-worktree-setup-failed"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-7 max-w-full items-center gap-2 rounded text-sm focus-visible:focus-line"
      >
        <span className="text-fail [&_svg]:size-4">
          <RowGlyph icon={ChevronDown} status="failed" />
        </span>
        <span role="alert" className="truncate text-fail">
          Setting up the worktree failed
        </span>
        {exit && <span className="shrink-0 text-muted-foreground">{exit}</span>}
        <ChevronDown aria-hidden className={cn('size-3.5 shrink-0 text-muted-foreground', !open && '-rotate-90')} />
      </button>
      {open && <OutputBox output={setup.output} exit={exit} />}
      <div className="mt-3 ml-6 flex flex-wrap gap-2">
        <Button
          size="sm"
          data-testid="chat-worktree-setup-retry"
          disabled={asking}
          onClick={() => void ask(() => retryWorktreeSetup(port, chatId))}
        >
          Try again
        </Button>
        <Button
          size="sm"
          variant="outline"
          data-testid="chat-worktree-setup-start-anyway"
          disabled={asking}
          onClick={() => void ask(() => startWithoutSetup(port, chatId))}
        >
          Start anyway
        </Button>
      </div>
    </>
  );
}

export function WorktreeSetupRow(props: WaitingSetup) {
  return (
    <div data-testid="chat-worktree-setup" className="py-0.5">
      {props.setup.status === 'failed' ? <FailedSetup {...props} /> : <RunningSetup {...props} />}
    </div>
  );
}
