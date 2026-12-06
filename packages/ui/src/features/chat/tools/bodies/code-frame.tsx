/**
 * The pieces every Code Block in the transcript shares, each as shadcn's Code Block
 * docs compose it: a file's path as the title, the wrap toggle and the editor action
 * in `CodeBlockActions`, and Show More in `CodeBlockFooter`.
 */
import { useId, type ReactNode } from 'react';
import { ChevronDownIcon, FileCodeIcon, WrapTextIcon } from 'lucide-react';
import { toFileRef } from '@/lib/files/file-ref';
import { Button } from '@/components/ui/button';
import { CodeBlockFooter, CodeBlockTitle } from '@/components/ui/code-block';
import { useRetainedValue } from '@/components/ui/disclosure-state';
import { useFileBases } from '../chat-file-bases';
import { isTouchTranscript } from '../../transcript-density';

/**
 * Show More's cap while collapsed: the content's top padding in the small size beside a
 * header (`pt-1.5`, 6 px) and the preview's rows, and no more. The bottom padding sits
 * after the last rendered row inside the scroller, so counting it would uncover the top
 * of the next row; without it exactly that many rows show, and the last one fades into
 * the footer. The cap counts visual rows (`lh`), not source lines: an edit's hunk break
 * (`⋯`) and each extra row of a wrapped line take one, so such a preview shows fewer
 * source lines. Expanded, the cap rises rather than going (Show More › Max Height).
 * Static strings, so Tailwind sees each one.
 */
const COLLAPSED = {
  7: 'max-h-[calc(7lh+0.375rem)] overflow-y-hidden scroll-fade-y',
  12: 'max-h-[calc(12lh+0.375rem)] overflow-y-hidden scroll-fade-y',
  16: 'max-h-[calc(16lh+0.375rem)] overflow-y-hidden scroll-fade-y',
} as const;
const EXPANDED = 'max-h-96 scroll-fade-y';

export type PreviewLines = keyof typeof COLLAPSED;

/**
 * Show More for a body of `total` lines previewing `limit` rows. It is kept by `key`, so a
 * row scrolled away and back stays as the reader left it. `shown` is how many lines
 * to render: one past the preview while collapsed, so the content overflows the cap and
 * the fade runs. `slack` is how many lines past the preview still show whole without the
 * control: with the default two, a body of up to `limit + 2` lines shows in full (a
 * 14-line read, an 18-line edit).
 */
export function useShowMore(key: string, total: number, limit: PreviewLines, slack = 2) {
  const [expanded, setExpanded] = useRetainedValue(`all-lines:${key}`, false);
  const id = useId();
  // A few more lines (two, by default) cost less than the control that would hide them.
  const needed = total > limit + slack;
  const collapsed = needed && !expanded;
  return {
    needed,
    expanded,
    shown: collapsed ? limit + 1 : total,
    content: { id, className: needed ? (expanded ? EXPANDED : COLLAPSED[limit]) : undefined },
    toggle: () => setExpanded(!expanded),
  };
}

export function ShowMoreFooter({
  more,
  total,
  testId,
}: {
  more: ReturnType<typeof useShowMore>;
  total: number;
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
        {more.expanded ? 'Show less' : `Show all ${total} lines`}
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
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      data-transcript-desktop-action={desktopOnly || undefined}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      data-testid={testId}
      className={className}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/** A file's path as the project knows it, as the block's title. */
export function FileTitle({ path }: { path: string }) {
  const relative = toFileRef(path, useFileBases()).relative;
  return (
    <CodeBlockTitle title={relative}>
      <FileCodeIcon />
      {relative}
    </CodeBlockTitle>
  );
}
