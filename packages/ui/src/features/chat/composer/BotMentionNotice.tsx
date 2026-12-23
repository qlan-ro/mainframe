import { useState } from 'react';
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
  choose,
}: {
  items?: ConsultDraftChoice[];
  error: boolean;
  choose: (choice: ConsultDraftChoice) => void;
}) {
  if (error) return <p role="alert">Couldn’t load drafts. Reopen to try again.</p>;
  if (!items) return <p>Loading drafts…</p>;
  if (!items.length) return <p>No drafts in this project.</p>;
  return items.map((choice) => (
    <DropdownMenuItem
      key={choice.id}
      disabled={choice.cloud}
      data-testid={`consult-draft-${choice.id}`}
      onSelect={() => choose(choice)}
    >
      <span className="truncate">{choice.title}</span>
      <span className="shrink-0">{choice.cloud ? 'Cloud draft unavailable' : `Revision ${choice.revision}`}</span>
    </DropdownMenuItem>
  ));
}

function DraftPicker({ chip, pending }: { chip: string; pending: boolean }) {
  const mentions = useBotMentions();
  const [items, setItems] = useState<ConsultDraftChoice[]>();
  const [error, setError] = useState(false);
  if (!mentions?.loadDrafts) return null;
  const { selection, select, loadDrafts } = mentions;
  const current = selection?.key === chip ? selection.choice : undefined;
  function refresh(open: boolean) {
    if (!open) return;
    setItems(undefined);
    setError(false);
    void loadDrafts().then(setItems, () => setError(true));
  }
  return (
    <DropdownMenu onOpenChange={refresh}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          disabled={pending}
          data-testid="consult-draft"
          variant="ghost"
          size="sm"
          className="max-w-full"
        >
          <Paperclip />
          <span className="truncate">
            {current ? `${current.title} · revision ${current.revision}` : 'Attach private draft'}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="w-72">
        {current && (
          <DropdownMenuItem data-testid="consult-draft-remove" onSelect={() => select()}>
            Remove draft
          </DropdownMenuItem>
        )}
        <p className="px-2 py-1 text-meta text-muted-foreground">Text files only, up to 128 KiB total.</p>
        <DraftItems items={items} error={error} choose={(choice) => select({ key: chip, choice })} />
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
      <p className="px-1 pb-1 text-xs text-fail" role="alert">
        {failure.message}
      </p>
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
      {target && mentions?.note && <p data-testid="bot-mention-note">{mentions.note}</p>}
      {target && !target.shared && draft.targets.length === 1 && (
        <>
          {mentions?.choice}
          {!selected?.worker && <DraftPicker key={target.key} chip={target.key} pending={pending} />}
        </>
      )}
      {pending && <p>{mentions?.sending ?? 'Sending your question…'}</p>}
      {failure?.draft === draft && (
        <p className="text-fail" role="alert">
          {failure.message}
        </p>
      )}
    </div>
  );
}
