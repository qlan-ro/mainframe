import { FieldMessage } from '@/components/ui/field-feedback';
import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { MenuStateRow } from '@/features/shared/MenuStateRow';
import { useRef, useState } from 'react';
import { Paperclip } from 'lucide-react';
import type { ConsultDraftChoice } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useBotMentions } from './bot-mentions';
import type { BotMentionDraft } from './lexical/bot-mention-draft';
import { useBotMentionDraft, type LexicalComposerBridge } from './lexical/lexical-bridge';

function DraftItems({
  items,
  error,
  retry,
  choose,
}: {
  items?: ConsultDraftChoice[];
  error: boolean;
  retry: () => void;
  choose: (choice: ConsultDraftChoice) => void;
}) {
  const again = { onRetry: retry, testId: 'consult-drafts-retry' };
  if (error)
    return (
      <MenuStateRow state="failed" message="Couldn’t load the drafts" reason="The worker didn’t answer" {...again} />
    );
  if (!items) return <MenuStateRow state="loading" message="Loading the drafts…" {...again} />;
  if (!items.length)
    return (
      <div className="px-2.5">
        <StateRow state="empty" message="No drafts in this project" />
      </div>
    );
  return items.map((choice) => (
    <DropdownMenuItem
      key={choice.id}
      disabledReason={choice.cloud ? 'Shared drafts can’t be attached' : undefined}
      data-testid={`consult-draft-${choice.id}`}
      onSelect={() => choose(choice)}
    >
      <FadeLabel>{choice.title}</FadeLabel>
      {!choice.cloud && <span className="shrink-0">Revision {choice.revision}</span>}
    </DropdownMenuItem>
  ));
}

function DraftPicker({ chip, pending }: { chip: string; pending: boolean }) {
  const mentions = useBotMentions();
  const [items, setItems] = useState<ConsultDraftChoice[]>();
  const [error, setError] = useState(false);
  const request = useRef(0);
  if (!mentions?.loadDrafts) return null;
  const { selection, select, loadDrafts } = mentions;
  const current = selection?.key === chip ? selection.choice : undefined;
  function load() {
    setItems(undefined);
    setError(false);
    const current = ++request.current;
    void loadDrafts().then(
      (drafts) => current === request.current && setItems(drafts),
      () => current === request.current && setError(true),
    );
  }
  return (
    <DropdownMenu onOpenChange={(open) => open && load()}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          disabled={pending}
          data-testid="consult-draft"
          variant="ghost"
          className="-ml-2.5 max-w-full"
        >
          <Paperclip />
          <FadeLabel>{current ? `${current.title} · revision ${current.revision}` : 'Attach private draft'}</FadeLabel>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="w-72">
        {current && (
          <DropdownMenuItem data-testid="consult-draft-remove" onSelect={() => select()}>
            Remove draft
          </DropdownMenuItem>
        )}
        <p className="px-2 py-1 text-meta text-muted-foreground">Text files only, up to 128 KiB total.</p>
        <DraftItems items={items} error={error} retry={load} choose={(choice) => select({ key: chip, choice })} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function BotMentionNotice({
  bridge,
  pending,
  failure,
}: {
  bridge: LexicalComposerBridge | null;
  pending: boolean;
  failure: { draft: BotMentionDraft | null; message: string } | null;
}) {
  const draft = useBotMentionDraft(bridge);
  const mentions = useBotMentions();
  if (!draft) {
    return failure && !failure.draft ? (
      <div className="px-1 pb-1">
        <FieldMessage error={failure.message} />
      </div>
    ) : null;
  }
  const [target] = draft.targets;
  const selected = mentions?.bots.find((bot) => bot.id === target?.id);
  return (
    <div className="space-y-0.5 px-1 pb-1 text-xs text-muted-foreground" aria-live="polite">
      {target?.shared && (
        <p>
          {selected?.shared
            ? `Everyone with access to ${selected.worker ?? 'this bot’s worker'} can read this question and the reply.`
            : 'Choose the shared bot again to check who can read your question.'}
        </p>
      )}
      {selected && mentions?.note && <p data-testid="bot-mention-note">{mentions.note(selected)}</p>}
      {target && !target.shared && draft.targets.length === 1 && (
        <>
          {mentions?.choice}
          {!selected?.worker && <DraftPicker key={target.key} chip={target.key} pending={pending} />}
        </>
      )}
      {pending && <p>{mentions?.sending ?? 'Sending your question…'}</p>}
      {failure?.draft === draft && <FieldMessage error={failure.message} />}
    </div>
  );
}
