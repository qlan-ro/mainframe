import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import { workerInSentence } from '@/lib/daemon/local-target';
import type { BotEdit } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { useBotNavigation } from '@/features/projects/settings/use-bot-navigation';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FadeLabel } from '@/components/ui/fade-label';
import { useProjectSettings } from '../project-settings-store';
import { useUnsavedForm } from '../../shared/use-unsaved-form';
import { BotSkillsField } from '../bot-skills/BotSkillsField';
import type { Origin } from '../placement/placement-store';
import { useWorkerChoices, WorkerSelect } from '../placement/WorkerSelect';
import type { BotRow } from './bot-rows';
import { useBotEdit } from './use-bot-edit';

interface Props {
  row: BotRow;
  origin: Origin;
  projectName: string;
  close: () => void;
  saved: () => void;
}

type Edit = ReturnType<typeof useBotEdit>;

function TextField(props: {
  label: string;
  note: string;
  testId: string;
  value: string;
  disabled: boolean;
  autoFocus?: boolean;
  change: (text: string) => void;
}) {
  const { label, note, testId, value, disabled, autoFocus, change } = props;
  return (
    <div className="grid gap-2">
      <Label htmlFor={testId}>{label}</Label>
      <Textarea
        id={testId}
        data-testid={testId}
        className="max-h-48 min-h-20"
        autoFocus={autoFocus}
        disabled={disabled}
        value={value}
        onChange={(event) => change(event.target.value)}
      />
      <p className="text-meta text-muted-foreground">{note}</p>
    </div>
  );
}

/** A setting that can't be changed here. */
function Fact({ label, testId, children }: { label: string; testId: string; children: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm" data-testid={testId}>
      <span className="font-medium">{label}</span>
      <FadeLabel className="text-ink-secondary">{children}</FadeLabel>
    </div>
  );
}

/** Why the bot stays where it is, or nothing while it can still move. */
function fixedReason(row: BotRow, started: boolean) {
  if (row.everywhere) return `All your projects on ${workerInSentence(row.worker)} use this bot, so it stays there.`;
  if (started) return `Your chat with this bot is on ${workerInSentence(row.worker)}, so it stays there.`;
  return undefined;
}

function RunsOn({ row, edit }: { row: BotRow; edit: Edit }) {
  const choices = useWorkerChoices();
  const reason = fixedReason(row, !!edit.bot?.chatId);
  return (
    <div className="grid gap-1.5">
      {reason ? (
        <Fact label="Runs on" testId="bot-edit-worker">
          {row.worker}
        </Fact>
      ) : (
        <WorkerSelect
          label="Runs on"
          testId="bot-edit-worker"
          choices={choices}
          value={edit.worker}
          disabled={edit.busy}
          onChange={(worker) => worker && edit.setWorker(worker)}
        />
      )}
      <p className="text-meta text-muted-foreground">
        {reason ?? 'You can change this until your first chat with this bot.'}
      </p>
    </div>
  );
}

function Fields({ row, edit, draft }: { row: BotRow; edit: Edit; draft: BotEdit }) {
  const change = (part: Partial<BotEdit>) => edit.setDraft({ ...draft, ...part });
  return (
    <>
      <Label className="grid gap-2">
        Name
        <Input
          data-testid="bot-edit-name"
          value={draft.name}
          disabled={edit.busy}
          onChange={(event) => change({ name: event.target.value })}
        />
      </Label>
      <TextField
        label="Instructions"
        testId="bot-edit-instructions"
        note="Changes apply from its next turn."
        value={draft.instructions}
        disabled={edit.busy}
        change={(instructions) => change({ instructions })}
      />
      <BotSkillsField
        selected={draft.skills}
        onChange={(skills) => change({ skills })}
        available={edit.available}
        disabled={edit.busy}
      />
      <TextField
        label="Memory"
        testId="bot-edit-memory"
        note="What this bot remembers between turns. No other bot reads it."
        value={draft.memory}
        disabled={edit.busy}
        change={(memory) => change({ memory })}
      />
      <Fact label="Provider" testId="bot-edit-provider">
        {row.runsWith}
      </Fact>
      <RunsOn row={row} edit={edit} />
    </>
  );
}

export function PrivateBotPage({ row, origin, projectName, close, saved }: Props) {
  const edit = useBotEdit(row, origin, projectName, saved);
  const { draft, busy, error } = edit;
  const { leave } = useUnsavedForm({
    changed: edit.changed,
    saving: busy,
    notice: `Your changes to ${row.name} weren’t saved`,
    onClose: close,
    putAway: () => {
      const putBack = edit.putAway();
      const { projectId, showBot } = useProjectSettings.getState();
      return () => {
        putBack();
        if (projectId) showBot(projectId, row.key);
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
      data-testid={`bot-edit-${row.id}`}
    >
      <p className="text-body text-muted-foreground">
        {row.everywhere
          ? `Changes apply in all your projects on ${workerInSentence(row.worker)}.`
          : 'Only you can use this bot.'}
      </p>
      {draft && <Fields row={row} edit={edit} draft={draft} />}
      {!draft && !error && (
        <StateRow
          state="loading"
          message={`Loading ${row.name}…`}
          onRetry={edit.reload}
          testId="bot-edit-loading-retry"
        />
      )}
      <FieldMessage error={error} />
      <div className="sticky bottom-0 flex justify-end gap-2 bg-background py-3">
        {error && (
          <Button
            variant="ghost"
            className="sm:mr-auto"
            data-testid="bot-edit-reload"
            onClick={() => leave(edit.reload)}
          >
            Reload settings
          </Button>
        )}
        <Button variant="outline" disabled={busy} data-testid="bot-edit-cancel" onClick={() => leave()}>
          Cancel
        </Button>
        <Button
          busy={busy}
          disabledReason={edit.ready ? undefined : (edit.missing ?? 'Nothing changed')}
          data-testid="bot-edit-save"
          onClick={() => void edit.save()}
        >
          {error && draft ? 'Try again' : 'Save'}
        </Button>
      </div>
    </div>
  );
}
