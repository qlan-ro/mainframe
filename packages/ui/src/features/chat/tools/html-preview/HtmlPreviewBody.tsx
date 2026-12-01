/** What an `html_render` row opens on (todo #437): run control, the running page, or why it can't show. */
import { useCallback, useState } from 'react';
import { Maximize2, Minimize2, Play, Square } from 'lucide-react';
import type { HtmlPreviewRef } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { BodyNote } from '../bodies/Surface';
import { HtmlPreviewFrame, PREVIEW_HEIGHT } from './HtmlPreviewFrame';
import { previewMountEnabled } from './mount-gate';
import { useHtmlPreview, type PreviewState } from './use-html-preview';

/** Shown instead of the run control while this build may not run pages (`mount-gate.ts`). */
const MOUNT_OFF =
  'Interactive previews are off in this version of Mainframe. It runs an agent’s page only in a renderer ' +
  'verified to block the page’s network, navigation and access to the app.';

const UNAVAILABLE: Record<Extract<PreviewState, { status: 'unavailable' }>['reason'], string> = {
  gone: 'This preview is no longer available. It was deleted with its chat, or another chat or call published it.',
  isolation: "This preview stays off: Mainframe couldn't confirm that this window blocks the page's network access.",
  error: "The preview couldn't be loaded.",
};

function Placeholder({
  state,
  height,
  onRun,
  testId,
}: {
  state: PreviewState;
  height?: number;
  onRun: () => void;
  testId: string;
}) {
  const loading = state.status === 'loading';
  const note =
    state.status === 'idle' && state.paused
      ? 'Stopped when it scrolled out of view.'
      : 'Runs the agent’s page in a sandbox with no network access.';
  return (
    <div
      className="flex flex-col items-start justify-center gap-1.5 rounded-[8px] border border-dashed border-border px-3 py-2.5"
      style={height ? { height } : undefined}
    >
      <Button variant="outline" size="xs" data-testid={`${testId}-run`} disabled={loading} onClick={onRun}>
        {loading ? <Spinner /> : <Play />}
        {loading ? 'Opening preview…' : 'Show preview'}
      </Button>
      <span className="mf-tr-meta text-muted-foreground">{note}</span>
    </div>
  );
}

interface BodyProps {
  chatId: string | undefined;
  /** The call that published the preview: the daemon resolves it only through that call. */
  toolCallId: string;
  reference: HtmlPreviewRef;
  testId: string;
}

export function HtmlPreviewBody(props: BodyProps) {
  if (!previewMountEnabled())
    return (
      <div data-testid={`${props.testId}-off`}>
        <BodyNote>{MOUNT_OFF}</BodyNote>
      </div>
    );
  return <RunnablePreview {...props} />;
}

function RunnablePreview({ chatId, toolCallId, reference, testId }: BodyProps) {
  const { state, run, stop } = useHtmlPreview(chatId, toolCallId, reference);
  const [expanded, setExpanded] = useState(false);
  const pause = useCallback(() => stop(true), [stop]);
  const height = expanded ? PREVIEW_HEIGHT.expanded : PREVIEW_HEIGHT.collapsed;
  const title = reference.title ?? 'HTML preview';

  if (state.status === 'unavailable')
    return (
      <div data-testid={`${testId}-unavailable`}>
        <BodyNote>{UNAVAILABLE[state.reason]}</BodyNote>
        {state.reason !== 'gone' && (
          <Button variant="outline" size="xs" data-testid={`${testId}-retry`} onClick={run}>
            Try again
          </Button>
        )}
      </div>
    );
  if (state.status !== 'ready')
    return (
      <Placeholder
        state={state}
        // A paused page keeps its space, so the rows around it don't move.
        height={state.status === 'idle' && state.paused ? height : undefined}
        onRun={run}
        testId={testId}
      />
    );
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <HtmlPreviewFrame
        html={state.html}
        title={title}
        expanded={expanded}
        testId={`${testId}-frame`}
        onLeave={pause}
      />
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="xs"
          data-testid={`${testId}-expand`}
          aria-pressed={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
          {expanded ? 'Collapse' : 'Expand'}
        </Button>
        <Button variant="ghost" size="xs" data-testid={`${testId}-stop`} onClick={() => stop()}>
          <Square />
          Stop
        </Button>
        {!state.scripts && (
          <span data-testid={`${testId}-no-scripts`} className="mf-tr-meta ml-1 text-muted-foreground">
            Scripts don’t run in this window; the page shows without them.
          </span>
        )}
      </div>
    </div>
  );
}
