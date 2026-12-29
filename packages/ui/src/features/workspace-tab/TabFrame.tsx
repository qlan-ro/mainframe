import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { MessageSquarePlus, SquareDashed } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CaptureRegion } from './CaptureRegion';
import { TabTool } from './TabButtons';
import { TabFacts } from './TabFacts';
import { pickMarkedTarget } from './pick-target';
import { usePointing, type Pointing, type PointMode } from './use-pointing';

export interface PointTool {
  /** Why it can't work here. */
  off?: string;
  hint?: string;
}

interface TabFrameProps {
  testId?: string;
  /** What works on this content, at the left. */
  tools?: ReactNode;
  /** The … menu, last at the right. */
  menu?: ReactNode;
  comment?: PointTool & {
    /** Comments on what was pressed. False when nothing there can take a comment. */
    pick?: (event: MouseEvent<HTMLElement>, content: HTMLElement) => boolean;
    /** Comments on what is already chosen, before anything is pressed. */
    now?: (content: HTMLElement, byKeyboard: boolean) => boolean;
  };
  capture?: PointTool;
  /** Which button is on when the tab opens. */
  startsOn?: PointMode;
  /** A tab that does its own picking gives its state here. */
  pointing?: Pointing;
  facts: readonly ReactNode[];
  end?: ReactNode;
  /** Instead of the facts. */
  foot?: ReactNode;
  children: ReactNode;
}

const PICKING =
  '[&_[data-comment-target]:hover]:bg-primary/10 [&_.cm-editor:not(.cm-merge-a)_.cm-line:hover]:bg-primary/10 [&_.xterm-rows]:pointer-events-auto! [&_.xterm-rows>div:hover]:bg-primary/10 [&_*]:cursor-pointer! [&_.cm-merge-a_*]:cursor-default!';

function useEscape({ mode, stop }: Pointing) {
  useEffect(() => {
    if (!mode) return undefined;
    const end = (event: globalThis.KeyboardEvent) => {
      // A note that is open takes it first.
      if (event.key === 'Escape' && !event.defaultPrevented) stop();
    };
    window.addEventListener('keydown', end);
    return () => window.removeEventListener('keydown', end);
  }, [mode, stop]);
}

/** Buttons above, content, facts below: the same two lines for every kind of workspace tab. */
export function TabFrame(props: TabFrameProps) {
  const { testId, tools, menu, comment = {}, capture = {}, facts, end, foot, children } = props;
  const own = usePointing(props.startsOn);
  const pointing = props.pointing ?? own;
  const { mode, toggle, stop } = pointing;
  const content = useRef<HTMLDivElement>(null);
  useEscape(pointing);
  const picking = mode === 'comment' && !props.pointing;

  function takeWhole(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Enter' || !mode || !pointing.whole) return;
    event.preventDefault();
    pointing.whole();
  }

  function press(event: MouseEvent<HTMLElement>) {
    if (!picking || !content.current) return;
    event.preventDefault();
    event.stopPropagation();
    if ((comment.pick ?? pickMarkedTarget)(event, content.current)) stop();
  }

  /** The press belongs to the pick: an editor or a terminal would move its cursor or start a selection. */
  function hold(event: MouseEvent<HTMLElement>) {
    if (!picking) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div data-tab-frame data-testid={testId} className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div
        role="toolbar"
        aria-label="This tab"
        className="@container/tab-bar flex h-8 shrink-0 items-center gap-1 border-b border-border bg-background px-2"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">{tools}</div>
        <TabTool
          icon={MessageSquarePlus}
          label="Comment"
          hint={comment.hint}
          testId="tab-comment"
          on={mode === 'comment'}
          disabledReason={comment.off}
          onKeyDown={takeWhole}
          onClick={(event) => {
            const now = mode !== 'comment' && content.current && comment.now?.(content.current, event.detail === 0);
            if (!now) toggle('comment');
          }}
        />
        <TabTool
          icon={SquareDashed}
          label="Capture"
          hint={capture.hint}
          testId="tab-capture"
          on={mode === 'capture'}
          disabledReason={capture.off}
          onKeyDown={takeWhole}
          onClick={() => toggle('capture')}
        />
        {menu}
      </div>
      <div
        ref={content}
        data-picking={picking || undefined}
        onClickCapture={press}
        onMouseDownCapture={hold}
        className={cn('relative flex min-h-0 flex-1 flex-col overflow-hidden', picking && PICKING)}
      >
        {children}
        {mode === 'capture' && !props.pointing && <CaptureRegion content={content} close={stop} />}
      </div>
      {foot ?? <TabFacts facts={facts} end={end} />}
    </div>
  );
}
