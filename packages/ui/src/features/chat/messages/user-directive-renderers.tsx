import { FadeLabel } from '@/components/ui/fade-label';
import { FileRefLink } from '../parts/FileRefLink';
import { SentQuote } from './SentQuote';
import { FromAnotherWorker } from '../links/another-worker';
/**
 * user-directive-renderers — inline renderers for directives inside user text.
 *
 * Four tokens reach here from `mainframeUserFormatter`:
 *   /command      → boxed chip (design 7.1)
 *   @mention      → file link
 *   @session[…]   → SessionChip
 *   @key:…        → KeyChip, the name of a saved credential
 *
 * Only the first string child of a paragraph can open a slash-command, so the
 * inline formatter (no command recognition) renders every later child.
 */
import { Children, useContext, type ReactNode } from 'react';
import { KeyRound, MessageSquare, Wrench } from 'lucide-react';
import { createDirectiveText } from '@/components/ui/assistant-ui/directive-text';
import { cn } from '@/lib/utils';
import { markdownComponents } from '../parts/markdown-text';
import { labelSlug } from '../session-references/reference-label';
import { mainframeUserFormatter, mainframeUserInlineFormatter } from './user-directives';

const COMPLETE = { type: 'complete' } as const;

/** The toolbar chip shape, so a reference reads as the same object class. On v2
 *  this is `Badge variant="outline"` geometry with a `muted` fill — `accent` is
 *  already an alpha token, so a fill modifier on it compounds toward invisible. */
const SESSION_CHIP =
  'inline-flex h-5 min-w-0 max-w-[230px] items-center gap-1 rounded-4xl border border-border bg-muted px-2 align-middle font-mono text-xs font-normal text-muted-foreground';

/**
 * A session reference, shown as its disambiguated label. The path and project
 * stay out of the transcript — the label is what the user picked and what the
 * agent reads in the reference line above the message.
 */
function SessionChip({ id }: { id: string }) {
  return (
    <span
      data-testid={`chat-message-session-chip-${labelSlug(id)}`}
      data-directive-type="session"
      className={SESSION_CHIP}
    >
      <MessageSquare size={12} className="shrink-0" />
      <FadeLabel>{id}</FadeLabel>
    </span>
  );
}

function KeyChip({ id }: { id: string }) {
  return (
    <span data-directive-type="credential" className={cn(SESSION_CHIP, 'text-accent-ink')}>
      <KeyRound size={12} className="shrink-0" aria-label="Credential" />
      <FadeLabel>{id}</FadeLabel>
    </span>
  );
}

function Mention({ id, label }: { id: string; label: string }) {
  const elsewhere = useContext(FromAnotherWorker);
  if (elsewhere || /^[a-z][a-z0-9+.-]*:/i.test(id)) return <>{label}</>;
  return (
    <FileRefLink data-directive-type="mention" href={id} fileTarget={{ path: id }}>
      {label}
    </FileRefLink>
  );
}

const CHIP_RENDERERS = {
  mention: Mention,
  credential: ({ id }: { id: string }) => <KeyChip id={id} />,
  session: ({ id }: { id: string }) => <SessionChip id={id} />,
};

const UserDirectiveText = createDirectiveText(mainframeUserFormatter, {
  iconMap: { command: Wrench },
  renderers: CHIP_RENDERERS,
});

const UserInlineDirectiveText = createDirectiveText(mainframeUserInlineFormatter, {
  renderers: CHIP_RENDERERS,
});

/**
 * `<p>` override for react-markdown. Every string child is scanned for
 * directives; non-string children (bold, links, code) pass through untouched.
 */
function DirectiveParagraph({ children, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  const kids = Children.toArray(children);
  return (
    <p {...props}>
      {kids.map((child: ReactNode, i) =>
        typeof child !== 'string' ? (
          child
        ) : i === 0 ? (
          <UserDirectiveText key={i} type="text" text={child} status={COMPLETE} />
        ) : (
          <UserInlineDirectiveText key={i} type="text" text={child} status={COMPLETE} />
        ),
      )}
    </p>
  );
}

export const userMarkdownComponents = { ...markdownComponents, p: DirectiveParagraph, blockquote: SentQuote };
