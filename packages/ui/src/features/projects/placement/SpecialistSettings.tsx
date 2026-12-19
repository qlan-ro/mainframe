/**
 * Project settings → Bots: one private specialist's delegation mode and
 * instructions (J35), read and saved on the worker the specialist runs on.
 */
import { useEffect, useState } from 'react';
import type { BotSettings } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { workerApi } from './worker-client';

export interface SpecialistRef {
  workerId: string;
  projectId: string;
  botId: string;
  personal?: boolean;
  name: string;
}

type Delegation = BotSettings['delegation'];
const MODES: [Delegation, string][] = [
  ['ask', 'Ask first'],
  ['manual', 'Manual'],
];

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message) || fallback;

function useSpecialistSettings({ workerId, projectId, botId, name }: SpecialistRef, done: () => void) {
  const [read, setRead] = useState<BotSettings>();
  const [draft, setDraft] = useState<BotSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reads, reread] = useState(0);
  useEffect(() => {
    let live = true;
    workerApi(workerId)
      .then((api) => api.directory(projectId))
      .then(({ bots }) => {
        const bot = bots.find((b) => b.id === botId && !b.coordinator && !b.shared);
        if (!live) return;
        if (!bot) return setError(`${name} is no longer on that worker.`);
        const current = { instructions: bot.instructions, delegation: bot.delegation };
        setRead(current);
        setDraft(current);
      })
      .catch((e: unknown) => live && setError(message(e, `Couldn’t load ${name}’s settings.`)));
    return () => {
      live = false;
    };
  }, [workerId, projectId, botId, name, reads]);
  async function save() {
    if (!read || !draft || busy) return;
    setBusy(true);
    try {
      await (await workerApi(workerId)).saveSettings(projectId, botId, { ...draft, previous: read });
      done();
    } catch (e) {
      setError(message(e, `Couldn’t save ${name}’s settings.`));
      setBusy(false);
    }
  }
  const reload = () => {
    setRead(undefined);
    setDraft(undefined);
    setError('');
    setBusy(false);
    reread((n) => n + 1);
  };
  return { draft, setDraft, busy, error, save, reload };
}

function ModeChoice({ name, value, change }: { name: string; value: Delegation; change: (d: Delegation) => void }) {
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">Delegation</span>
        <ToggleGroup
          type="single"
          aria-label="Delegation"
          variant="outline"
          size="sm"
          value={value}
          onValueChange={(v) => v && change(v as Delegation)}
        >
          {MODES.map(([mode, label]) => (
            <ToggleGroupItem key={mode} value={mode} data-testid={`specialist-mode-${mode}`} className="flex-none px-3">
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <p className="text-meta text-muted-foreground" data-testid="specialist-mode-help">
        {value === 'ask'
          ? `The coordinator can propose work for ${name}. Nothing runs until you approve it.`
          : `The coordinator never proposes work for ${name}. Only your own requests reach it.`}{' '}
        Your @mentions and {name}’s own conversation work in either mode.
      </p>
    </div>
  );
}

export function SpecialistSettings({ target, close }: { target: SpecialistRef; close: () => void }) {
  const { draft, setDraft, busy, error, save, reload } = useSpecialistSettings(target, close);
  const { botId, name } = target;
  return (
    <div className="grid gap-3 rounded-md border border-border p-3" data-testid={`specialist-settings-${botId}`}>
      {draft ? (
        <>
          <ModeChoice
            name={name}
            value={draft.delegation}
            change={(delegation) => setDraft({ ...draft, delegation })}
          />
          <Label className="grid gap-2">
            {name}’s instructions
            <Textarea
              data-testid="specialist-instructions-input"
              disabled={busy}
              className="min-h-24"
              value={draft.instructions}
              onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
            />
          </Label>
          <p className="text-meta text-muted-foreground">
            {name}’s conversation keeps its history. Its next turn follows these instructions.
          </p>
        </>
      ) : (
        !error && <span role="status">Loading {name}’s settings…</span>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {error && (
          <Button variant="ghost" size="sm" data-testid="specialist-settings-reload" onClick={reload}>
            Reload
          </Button>
        )}
        <Button variant="ghost" size="sm" data-testid="specialist-settings-cancel" onClick={close}>
          Cancel
        </Button>
        <Button size="sm" disabled={!draft || busy} data-testid="specialist-settings-save" onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}
