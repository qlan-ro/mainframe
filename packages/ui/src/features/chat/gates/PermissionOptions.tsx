import { FadeLabel } from '@/components/ui/fade-label';
import { useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import type { VariantProps } from 'class-variance-authority';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { PermissionOption, PermissionOptionKind } from '@qlan-ro/mainframe-types';
import { GateActions, GATE_BUTTON, GATE_OUTLINE, GATE_PINNED, GATE_PRIMARY } from './shared/GateShell';
import type { GrantLine } from './permission-grants';
import { PermissionReadDialog } from './PermissionReadDialog';
import type { AllowedPart, ShownToEnd } from './use-shown-to-end';

type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];

/**
 * Visual treatment keyed by `kind`, never by `optionId`/`name` (spec decision
 * 12). A kind outside this map — an adapter extension the client doesn't
 * recognize yet, which the boundary schema deliberately lets through (spec
 * decision 25) — still renders, styled neutrally by the `secondary` fallback
 * below; it is never dropped, and its styling is never guessed from its id or
 * label.
 */
const KIND_VARIANT: Partial<Record<PermissionOptionKind, ButtonVariant>> = {
  allow_once: 'default',
  allow_always: 'outline',
  reject_once: 'outline',
  reject_always: 'outline',
};

const KIND_CLASS: Partial<Record<PermissionOptionKind, string>> = {
  allow_once: GATE_PRIMARY,
  allow_always: GATE_OUTLINE,
  reject_once: GATE_OUTLINE,
  reject_always: GATE_OUTLINE,
};

/** What an "always" answer saves, on its own button: the rule, or how many changes. */
function SavedBadge({ grants }: { grants: readonly GrantLine[] }) {
  const badge = 'rounded-[4px] bg-code-surface px-[5px] py-px text-meta/[normal] text-ink-secondary';
  const [only] = grants;
  if (!only) return null;
  return grants.length === 1 && !only.whole ? (
    <code data-testid="chat-permission-rule" dir="ltr" className={cn(badge, 'stored-order max-w-60 min-w-0 font-mono')}>
      <FadeLabel className="whitespace-pre">{only.subject}</FadeLabel>
    </code>
  ) : (
    <span data-testid="chat-permission-grant-count" className={cn(badge, 'tabular-nums')}>
      {grants.length === 1 ? '1 change' : `${grants.length} changes`}
    </span>
  );
}

/** Only these answers allow nothing; a kind this build does not know counts as allowing. */
const REFUSING: readonly string[] = ['reject_once', 'reject_always'];

interface FooterProps {
  options: PermissionOption[];
  grants: readonly GrantLine[];
  parts: readonly AllowedPart[];
  shown: ShownToEnd;
  onSelect: (option: PermissionOption) => void;
}

function focusAnswer(root: HTMLDivElement | null) {
  const target =
    root?.querySelector<HTMLElement>('[data-gate-show-rest]') ??
    root?.querySelector<HTMLElement>('button:not([aria-disabled="true"]):not(:disabled)');
  target?.focus();
}

/**
 * The request may be gone, or replaced, by the time the reader closes. Focus then
 * goes to the next request as a whole, or to the thread: never to an answer or the
 * composer, where a key pressed for the text just read would answer or send.
 */
function restoreReadFocus(footer: HTMLDivElement | null, thread: HTMLElement | null) {
  if (footer) return focusAnswer(footer);
  if (!thread?.isConnected || document.activeElement !== document.body) return;
  const target = thread.querySelector<HTMLElement>('[data-chat-gate]') ?? thread;
  target.tabIndex = -1;
  target.focus();
}

function ShowRest({ part, onShow }: { part: AllowedPart; onShow: () => void }) {
  return (
    <div className="basis-full">
      <Button
        variant="outline"
        data-testid="chat-permission-show-rest"
        data-gate-show-rest
        className="h-auto min-h-8 max-w-full whitespace-normal"
        onClick={(event) => {
          if (event.detail <= 1) onShow();
        }}
      >
        <ArrowDown data-icon="inline-start" />
        Show the rest of {part.name}
      </Button>
    </div>
  );
}

const LABELS: Record<string, string> = {
  'accept:Accept': 'Allow once',
  'acceptForSession:Accept for session': 'Allow for this session',
  'decline:Decline': 'Deny',
};

/** Providers and older workers name the refusal “Reject”. */
const answerLabel = ({ optionId, name, kind }: PermissionOption) =>
  kind === 'reject_once' && name === 'Reject' ? 'Deny' : (LABELS[`${optionId}:${name}`] ?? name);

function PermissionAnswer({
  option,
  grants,
  locked,
  onSelect,
}: Pick<FooterProps, 'grants' | 'onSelect'> & {
  option: PermissionOption;
  /** What to read to its end first. */
  locked: string | undefined;
}) {
  const reason = REFUSING.includes(option.kind) ? undefined : locked;
  return (
    <Button
      variant={KIND_VARIANT[option.kind as PermissionOptionKind] ?? 'secondary'}
      className={cn(GATE_BUTTON, KIND_CLASS[option.kind as PermissionOptionKind])}
      data-permission-kind={option.kind}
      data-testid={`chat-permission-option-${option.optionId}`}
      disabledReasonSide="bottom"
      disabledReason={reason}
      onClick={() => onSelect(option)}
    >
      {answerLabel(option)}
      {option.kind === 'allow_always' && <SavedBadge grants={grants} />}
    </Button>
  );
}

export function OptionsFooter({ options, grants, parts, shown, onSelect }: FooterProps) {
  const { rest, locked } = shown;
  const footer = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLElement | null>(null);
  const [readingId, setReadingId] = useState<string>();
  const reading = parts.find((part) => part.id === readingId);
  const orderedOptions =
    document.documentElement.dataset.transcriptDensity === 'touch'
      ? [
          ...options.filter((option) => option.kind !== 'allow_always'),
          ...options.filter((option) => option.kind === 'allow_always'),
        ]
      : options;
  return (
    <GateActions ref={footer} data-testid="chat-permission-options" data-gate-answers className={GATE_PINNED}>
      {rest && (
        <ShowRest
          part={rest}
          onShow={() => {
            if (!shown.showRest()) {
              thread.current = footer.current?.closest<HTMLElement>('[data-testid="chat-thread"]') ?? null;
              setReadingId(rest.id);
            }
          }}
        />
      )}
      {reading && (
        <PermissionReadDialog
          part={reading}
          onClose={() => setReadingId(undefined)}
          onRestoreFocus={() => restoreReadFocus(footer.current, thread.current)}
          onRead={() => shown.confirmRest(reading)}
        />
      )}
      {orderedOptions.map((option) => (
        <PermissionAnswer
          key={option.optionId}
          option={option}
          grants={grants}
          locked={locked ? `Read ${rest?.name ?? 'the request'} to the end first` : undefined}
          onSelect={onSelect}
        />
      ))}
    </GateActions>
  );
}
