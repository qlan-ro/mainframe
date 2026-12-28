/**
 * The pieces every Code Block in the transcript shares, each as shadcn's Code Block
 * docs compose it: a file's path as the title, the wrap toggle and the editor action
 * in `CodeBlockActions`, and Show More in `CodeBlockFooter`.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { useId, type ReactNode } from 'react';
import { ChevronDownIcon, FileCodeIcon, WrapTextIcon } from 'lucide-react';
import { toFileRef } from '@/lib/files/file-ref';
import { Button } from '@/components/ui/button';
import { CodeBlockFooter, CodeBlockTitle } from '@/components/ui/code-block';
import { useRetainedValue } from '@/components/ui/disclosure-state';
import { useFileBases } from '../chat-file-bases';
import { isTouchTranscript } from '../../transcript-density';

const COLLAPSED = {
  7: 'max-h-[calc(7lh+0.375rem)] overflow-y-hidden scroll-fade-y',
  12: 'max-h-[calc(12lh+0.375rem)] overflow-y-hidden scroll-fade-y',
  20: 'max-h-[calc(20lh+1.5rem)] scroll-fade-y',
} as const;
const EXPANDED = 'max-h-96 scroll-fade-y';

export type PreviewLines = keyof typeof COLLAPSED;

export function useShowMore(key: string, total: number, limit: PreviewLines, slack = 2) {
  const more = usePreviewToggle(key, total > limit + slack, limit);
  return { ...more, shown: more.needed && !more.expanded ? limit + 1 : total };
}

export function usePreviewToggle(key: string, needed: boolean, limit: PreviewLines) {
  const [expanded, setExpanded] = useRetainedValue(`all-lines:${key}`, false);
  const id = useId();
  return {
    needed,
    expanded,
    content: { id, className: needed ? (expanded ? EXPANDED : COLLAPSED[limit]) : undefined },
    toggle: () => setExpanded(!expanded),
  };
}

export function ShowMoreFooter({
  more,
  remaining,
  total,
  testId,
}: {
  more: ReturnType<typeof usePreviewToggle>;
  total: number;
  remaining?: number;
  testId: string;
}) {
  if (!more.needed) return null;
  return (
    <CodeBlockFooter className="justify-center">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        data-testid={testId}
        aria-expanded={more.expanded}
        aria-controls={more.content.id}
        onClick={more.toggle}
      >
        <ChevronDownIcon className="transition-transform in-aria-expanded:rotate-180" />
        {more.expanded
          ? 'Show less'
          : remaining
            ? `Show ${remaining} more ${remaining === 1 ? 'line' : 'lines'}`
            : `Show all ${total} lines`}
      </Button>
    </CodeBlockFooter>
  );
}

/** Whether a body wraps its lines, kept by `key` like Show More. */
export function useWrap(key: string, initial = isTouchTranscript()) {
  const [wrap, setWrap] = useRetainedValue(`wrap-lines:${key}`, initial);
  return { wrap, toggle: () => setWrap(!wrap) };
}

export function WrapToggle({ wrap, onToggle, testId }: { wrap: boolean; onToggle: () => void; testId: string }) {
  return (
    <CodeAction
      label="Wrap lines"
      testId={testId}
      aria-pressed={wrap}
      className="aria-pressed:text-foreground"
      onClick={onToggle}
    >
      <WrapTextIcon />
    </CodeAction>
  );
}

/** A ghost icon button in `CodeBlockActions`, named by its tooltip and its label. */
export function CodeAction({
  label,
  testId,
  onClick,
  className,
  desktopOnly = false,
  children,
  'aria-pressed': pressed,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  className?: string;
  desktopOnly?: boolean;
  children: ReactNode;
  'aria-pressed'?: boolean;
}) {
  return (
    <Hint label={label}>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        data-transcript-desktop-action={desktopOnly || undefined}
        aria-label={label}
        aria-pressed={pressed}
        data-testid={testId}
        className={className}
        onClick={onClick}
      >
        {children}
      </Button>
    </Hint>
  );
}

/** A file's path as the project knows it, as the block's title. */
export function FileTitle({ path }: { path: string }) {
  const relative = toFileRef(path, useFileBases()).relative;
  return (
    <CodeBlockTitle className="flex items-center">
      <FileCodeIcon className="shrink-0" />
      <FadeLabel>{relative}</FadeLabel>
    </CodeBlockTitle>
  );
}
