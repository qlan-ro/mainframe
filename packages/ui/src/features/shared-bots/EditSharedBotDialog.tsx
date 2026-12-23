import { useEffect, useRef } from 'react';
import type { SharedBot, SharedBotSettings } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAdapters } from '@/store/adapters';
import { CloudAway } from '../cloud/CloudAway';
import { describeModel } from '../projects/settings/bot-rows';
import { Failure } from '../projects/settings/Failure';
import { useDiscardGuard } from '../shared/use-discard-guard';
import { audienceText, type Audience, type Scope } from './audience';
import { SharedBotFields } from './SharedBotFields';
import { useSharedBotEdit } from './use-shared-bot-edit';

interface Props {
  bot: SharedBot;
  scope: Scope;
  audience: Audience;
  close: () => void;
  saved: () => void;
}
type Edit = ReturnType<typeof useSharedBotEdit>;

function Conflict({ latest, edit, audience }: { latest: SharedBotSettings; edit: Edit; audience: Audience }) {
  const models = useAdapters().find((a) => a.id === latest.adapterId)?.models;
  const model = models?.find((m) => m.id === latest.model)?.label ?? latest.model;
  const block = useRef<HTMLDivElement>(null);
  useEffect(() => block.current?.scrollIntoView?.({ block: 'nearest' }), []);
  return (
    <div ref={block} role="alert" className="grid gap-2 text-sm" data-testid="shared-bot-edit-conflict">
      <p>This bot changed while you were editing. This is the saved version.</p>
      <div className="grid gap-1 border-l border-border pl-3 text-muted-foreground">
        <p>
          {latest.name} · {model ?? 'Worker’s default'} · {audienceText(audience, latest)}
        </p>
        <p className="max-h-32 overflow-auto break-words whitespace-pre-wrap">
          {latest.instructions || 'No instructions'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" data-testid="shared-bot-edit-keep" onClick={edit.keep}>
          Keep editing mine
        </Button>
        <Button size="sm" variant="ghost" data-testid="shared-bot-edit-use-latest" onClick={edit.discard}>
          Discard mine
        </Button>
      </div>
    </div>
  );
}

/** The project owner's settings of a shared bot. */
export function EditSharedBotDialog({ bot, scope, audience, close, saved }: Props) {
  const edit = useSharedBotEdit(scope, bot, saved);
  const { draft, latest, busy, error } = edit;
  const provider = describeModel(useAdapters(), bot.adapterId);
  const { leave, keepOpen } = useDiscardGuard({
    changed: edit.dirty,
    saving: busy,
    body: `Your changes to ${bot.name} are not saved.`,
    onClose: close,
  });
  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        showCloseButton={!busy}
        data-testid={`shared-bot-edit-${bot.id}`}
        onInteractOutside={keepOpen}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>Edit {bot.name}</DialogTitle>
          <DialogDescription>
            Runs on {bot.workerName} with {provider}. Everyone who can use it can read all its conversations.
          </DialogDescription>
        </DialogHeader>
        <CloudAway />
        {draft && <SharedBotFields edit={edit} draft={draft} audience={audience} />}
        {!draft && !error && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading {bot.name}…
          </p>
        )}
        {latest && <Conflict latest={latest} edit={edit} audience={audience} />}
        <Failure>{!latest && error}</Failure>
        <DialogFooter>
          {error && !latest && !draft && (
            <Button variant="ghost" className="sm:mr-auto" data-testid="shared-bot-edit-retry" onClick={edit.retry}>
              Retry
            </Button>
          )}
          <Button variant="outline" disabled={busy} data-testid="shared-bot-edit-cancel" onClick={() => leave()}>
            Cancel
          </Button>
          <Button
            disabled={!edit.dirty || !draft?.name.trim() || busy || !!latest}
            data-testid="shared-bot-edit-save"
            onClick={() => void edit.save()}
          >
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
