/** What an `html_render` row opens on (todo #437): run control, the running page, or why it can't show. */
import { useCallback, useState } from 'react';
import { Maximize2, Minimize2, Play, Square } from 'lucide-react';
import type { HtmlPreviewRef } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { BodyNote } from '../bodies/Surface';
import { HtmlPreviewFrame, PREVIEW_HEIGHT } from './HtmlPreviewFrame';
import { usePreviewRenderer } from './mount-gate';
import { useHtmlPreview, type PreviewState } from './use-html-preview';

/** Shown instead of the run control where this client has no isolated renderer (`mount-gate.ts`). */
const MOUNT_OFF =
  'Interactive previews aren’t available here. Mainframe runs an agent’s page only in the macOS desktop app, ' +
  'in an isolated view that blocks the page’s network, navigation and access to the app.';

type Unavailable = Extract<PreviewState, { status: 'unavailable' }>;

const UNAVAILABLE: Record<Unavailable['reason'], string> = {
  gone: 'This preview is no longer available. It was deleted with its chat, or another chat or call published it.',
  isolation: "This preview stays off: Mainframe couldn't confirm the page would be isolated.",
  error: "The preview couldn't be loaded.",
  open: "The preview couldn't open.",
};

/** The note for a preview that can't show. An isolation refusal names the checks that failed; a failed open says why. */
function unavailableText(state: Unavailable): string {
  if (state.reason === 'isolation' && state.detail)
    return `This preview stays off: Mainframe couldn't confirm the page would be isolated. Failed: ${state.detail}.`;
  if (state.reason === 'open' && state.detail) return `The preview couldn't open: ${state.detail}.`;
  return UNAVAILABLE[state.reason];
}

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
      : 'Runs the agent’s page in an isolated view with no network access.';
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
  const renderer = usePreviewRenderer();
  if (renderer === 'checking') return null;
  if (renderer === 'unavailable')
    return (
      <div data-testid={`${props.testId}-off`}>
        <BodyNote>{MOUNT_OFF}</BodyNote>
      </div>
    );
  return <RunnablePreview {...props} />;
}

function RunnablePreview({ chatId, toolCallId, reference, testId }: BodyProps) {
  const { state, run, stop, fail } = useHtmlPreview(chatId, toolCallId, reference);
  const [expanded, setExpanded] = useState(false);
  const pause = useCallback(() => stop(true), [stop]);
  const height = expanded ? PREVIEW_HEIGHT.expanded : PREVIEW_HEIGHT.collapsed;
  const title = reference.title ?? 'HTML preview';

  if (state.status === 'unavailable')
    return (
      <div data-testid={`${testId}-unavailable`}>
        <BodyNote>{unavailableText(state)}</BodyNote>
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
        onOpenFailed={fail}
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
      </div>
    </div>
  );
}
