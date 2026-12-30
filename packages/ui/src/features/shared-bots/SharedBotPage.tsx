import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useRef } from 'react';
import type { SharedBot, SharedBotSettings } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { Button } from '@/components/ui/button';
import { useBotNavigation } from '@/features/projects/settings/use-bot-navigation';

import { useAdapters } from '@/store/adapters';
import { CloudAway } from '../cloud/CloudAway';
import { describeModel } from '../projects/settings/bot-rows';
import { useProjectSettings } from '../projects/project-settings-store';
import { useUnsavedForm } from '../shared/use-unsaved-form';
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
          {latest.name} {latest.purpose} · {model ?? 'Worker’s default'} · {audienceText(audience, latest)}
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
export function SharedBotPage({ bot, scope, audience, close, saved }: Props) {
  const edit = useSharedBotEdit(scope, bot, saved);
  const { draft, latest, busy, error } = edit;
  const provider = describeModel(useAdapters(), bot.adapterId);
  const { leave } = useUnsavedForm({
    changed: edit.dirty,
    saving: busy,
    notice: `Your changes to ${bot.name} weren’t saved`,
    onClose: close,
    putAway: () => {
      const putBack = edit.putAway();
      const { projectId, showBot } = useProjectSettings.getState();
      return () => {
        putBack();
        if (projectId) showBot(projectId, `shared:${bot.id}`);
      };
    },
  });
  useBotNavigation(leave);
  return (
    <div
      className="grid gap-4"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) leave();
      }}
      data-testid={`shared-bot-edit-${bot.id}`}
    >
      <p className="text-body text-muted-foreground">
        Runs on {bot.workerName} with {provider}. Everyone who can use it can read all its conversations.
      </p>
      <CloudAway />
      {draft && <SharedBotFields edit={edit} draft={draft} audience={audience} />}
      {!draft && !error && (
        <StateRow
          state="loading"
          message={`Loading ${bot.name}…`}
          onRetry={edit.retry}
          testId="shared-bot-edit-loading-retry"
        />
      )}
      {latest && <Conflict latest={latest} edit={edit} audience={audience} />}
      {error && !latest && !draft && (
        <StateRow
          state="failed"
          message={`Couldn’t load ${bot.name}`}
          reason={error}
          onRetry={edit.retry}
          testId="shared-bot-edit-retry"
        />
      )}
      {draft && !latest && <FieldMessage error={error} />}
      <div className="sticky bottom-0 flex justify-end gap-2 bg-background py-3">
        <Button variant="outline" disabled={busy} data-testid="shared-bot-edit-cancel" onClick={() => leave()}>
          Cancel
        </Button>
        <Button
          busy={busy}
          disabledReason={
            latest
              ? 'Choose which version to keep first'
              : !edit.dirty
                ? 'Nothing changed'
                : draft?.name.trim()
                  ? undefined
                  : 'The bot needs a name'
          }
          data-testid="shared-bot-edit-save"
          onClick={() => void edit.save()}
        >
          {error && draft ? 'Try again' : 'Save'}
        </Button>
      </div>
    </div>
  );
}
