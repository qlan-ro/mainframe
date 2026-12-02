/**
 * MarkdownPreview — renders a markdown STRING as warm-chrome prose for the
 * editor's Preview mode. Uses react-markdown directly (the chat's
 * MarkdownTextPrimitive is bound to assistant-ui message parts and can't render
 * an arbitrary buffer).
 *
 * Code blocks are the transcript's standalone Code Block (`MarkdownCodeBlock`): the
 * language as the title, wrap and Copy, highlighted through `useHighlightedCode`.
 *
 * The `notes` prop is optional: when a caller lifts a note set for this file
 * tab (see MarkdownEditorTab), each annotatable block (p, h1-h6, li, pre,
 * blockquote, table) gets the hover-revealed add-note affordance via
 * MarkdownAnnotatedBlock; absent, this renders exactly as before.
 */
import { useMemo, type ComponentPropsWithoutRef, type JSX, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import type { ExtraProps } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { useHost } from '@/lib/host';
import { urlTransform } from '@/features/chat/parts/markdown-url-transform';
import { MarkdownCodeBlock } from '@/features/chat/parts/markdown-code';
import { MarkdownAnnotatedBlock } from './MarkdownAnnotatedBlock';
import { MarkdownNotesProvider, type MarkdownNotesContextValue } from './markdown-notes-context';

type HastElement = NonNullable<ExtraProps['node']>;
type ElProps<T extends keyof JSX.IntrinsicElements> = ComponentPropsWithoutRef<T>;
type BlockProps<T extends keyof JSX.IntrinsicElements> = ElProps<T> & { node?: HastElement };

// ── Anchor ────────────────────────────────────────────────────────────────────

function Anchor({ href, children, ...props }: ElProps<'a'>) {
  const host = useHost();
  return (
    <a
      {...props}
      href={href}
      className="text-accent-ink underline underline-offset-2"
      onClick={(e) => {
        if (!href) return;
        e.preventDefault();
        void host.shell.openExternal(href);
      }}
    >
      {children}
    </a>
  );
}

// ── Code block ────────────────────────────────────────────────────────────────

/** A fenced block, as the transcript draws one. */
function CodeBlock({ className, children }: { className?: string; children?: ReactNode }) {
  const raw = String(children ?? '').replace(/\n$/, '');
  return <MarkdownCodeBlock code={raw} language={/language-(\w+)/.exec(className ?? '')?.[1]} />;
}

// ── Component map ─────────────────────────────────────────────────────────────
// Warm-chrome prose overrides. Self-contained so the preview doesn't depend on
// the assistant-ui code-block hooks the chat's markdownComponents rely on.
// Annotatable elements (p, h1-h6, li, pre, blockquote, table) wrap their
// rendered tag in MarkdownAnnotatedBlock, which no-ops without a notes context.

const components = {
  a: Anchor,
  h1: ({ node, ...p }: BlockProps<'h1'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <h1 {...p} className="mt-4 mb-2 text-base font-semibold text-foreground" />
    </MarkdownAnnotatedBlock>
  ),
  h2: ({ node, ...p }: BlockProps<'h2'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <h2 {...p} className="mt-4 mb-2 text-base font-semibold text-foreground" />
    </MarkdownAnnotatedBlock>
  ),
  h3: ({ node, ...p }: BlockProps<'h3'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <h3 {...p} className="mt-3 mb-1.5 text-sm font-semibold text-foreground" />
    </MarkdownAnnotatedBlock>
  ),
  h4: ({ node, ...p }: BlockProps<'h4'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <h4 {...p} className="mt-3 mb-1.5 text-sm font-semibold text-foreground" />
    </MarkdownAnnotatedBlock>
  ),
  h5: ({ node, ...p }: BlockProps<'h5'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <h5 {...p} className="mt-2 mb-1 text-xs font-semibold text-foreground" />
    </MarkdownAnnotatedBlock>
  ),
  h6: ({ node, ...p }: BlockProps<'h6'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <h6 {...p} className="mt-2 mb-1 text-xs font-semibold text-foreground" />
    </MarkdownAnnotatedBlock>
  ),
  p: ({ node, ...p }: BlockProps<'p'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <p {...p} className="my-2 text-sm leading-relaxed text-foreground" />
    </MarkdownAnnotatedBlock>
  ),
  ul: (p: ElProps<'ul'>) => <ul {...p} className="my-2 ml-5 list-disc text-sm text-foreground" />,
  ol: (p: ElProps<'ol'>) => <ol {...p} className="my-2 ml-5 list-decimal text-sm text-foreground" />,
  li: ({ node, ...p }: BlockProps<'li'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <li {...p} className="my-0.5" />
    </MarkdownAnnotatedBlock>
  ),
  blockquote: ({ node, ...p }: BlockProps<'blockquote'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <blockquote {...p} className="my-2 border-l-[3px] border-primary/40 pl-3 text-sm text-muted-foreground" />
    </MarkdownAnnotatedBlock>
  ),
  code: ({ className, children, ...props }: ElProps<'code'>) => {
    // Fenced code blocks carry a language-* class; inline code does not.
    if (className?.startsWith('language-')) {
      return <CodeBlock className={className}>{children}</CodeBlock>;
    }
    return (
      <code
        {...props}
        className="rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-mf-code-cmt"
      >
        {children}
      </code>
    );
  },
  // Suppress the default pre wrapper — CodeBlock renders its own <pre>; this
  // one only carries the fence's source position (fact: mdast-util-to-hast
  // patches position onto both the code node and its pre wrapper).
  pre: ({ node, children }: BlockProps<'pre'>) => (
    <MarkdownAnnotatedBlock node={node}>{children}</MarkdownAnnotatedBlock>
  ),
  table: ({ node, ...p }: BlockProps<'table'>) => (
    <MarkdownAnnotatedBlock node={node}>
      <div className="my-2 overflow-x-auto">
        <table {...p} className="w-full border-collapse text-sm" />
      </div>
    </MarkdownAnnotatedBlock>
  ),
  th: (p: ElProps<'th'>) => (
    <th
      {...p}
      className="border border-border bg-muted px-[12px] py-[7px] text-left font-semibold text-muted-foreground"
    />
  ),
  td: (p: ElProps<'td'>) => (
    <td {...p} className="border border-border px-[12px] py-[7px] even:bg-muted odd:bg-background" />
  ),
  hr: (p: ElProps<'hr'>) => <hr {...p} className="my-4 border-border" />,
};

// ── MarkdownPreview ───────────────────────────────────────────────────────────

interface MarkdownPreviewProps {
  value: string;
  /** Lifted note-set wiring; absent renders exactly as before (no annotation affordance). */
  notes?: Omit<MarkdownNotesContextValue, 'source'>;
}

export function MarkdownPreview({ value, notes }: MarkdownPreviewProps) {
  // The map is a module constant; only the <Markdown> element itself needs
  // memoizing so an unrelated re-render (e.g. a draft keystroke) doesn't give
  // every block a new component identity and remount an open note's widget.
  const markdownElement = useMemo(
    () => (
      <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} urlTransform={urlTransform} components={components}>
        {value}
      </Markdown>
    ),
    [value],
  );
  const notesContextValue: MarkdownNotesContextValue | null = notes ? { source: value, ...notes } : null;

  return (
    <div data-testid="markdown-preview" className="mf-editor-selectable h-full overflow-auto">
      <div className="px-10 pb-16 pt-[36px]">
        <MarkdownNotesProvider value={notesContextValue}>{markdownElement}</MarkdownNotesProvider>
      </div>
    </div>
  );
}
