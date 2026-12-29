import { useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { BotSkillsField } from './bot-skills/BotSkillsField';
import { missingSkills } from './bot-skills/use-bot-skills';
import { BotScope } from './BotScope';
import { choiceLabel, WorkerSelect } from './placement/WorkerSelect';
import type { NewBot } from './use-new-bot';

function ProviderField({ bot }: { bot: NewBot }) {
  const { adapters, adapter, setAdapter } = bot.provider;
  return (
    <Label className="flex items-center justify-between gap-3">
      Provider
      <Select value={adapter} onValueChange={setAdapter} disabled={bot.busy || !adapters.length}>
        <SelectTrigger className="w-56" aria-label="Provider" data-testid="bot-provider">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {adapters.map((a) => (
            <SelectItem data-testid={`bot-provider-${a.id}`} key={a.id} value={a.id}>
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Label>
  );
}

function WorkerField({ bot }: { bot: NewBot }) {
  const { runsOn, everyone, busy } = bot;
  const field = { label: 'Runs on', testId: 'bot-worker', disabled: busy };
  if (!everyone)
    return (
      <WorkerSelect
        {...field}
        choices={runsOn.choices}
        value={runsOn.worker}
        onChange={(id) => id && runsOn.setWorker(id)}
      />
    );
  return (
    <div className="grid gap-1">
      <WorkerSelect
        {...field}
        choices={everyone.workers.map((w) => ({ id: w.id, label: w.name }))}
        value={everyone.worker?.id}
        onChange={everyone.pick}
      />
      {everyone.notOffered && <p className="text-meta text-muted-foreground">{everyone.notOffered}</p>}
    </div>
  );
}

function workerName({ runsOn, everyone }: NewBot): string {
  if (everyone) return everyone.worker?.name ?? 'No worker';
  const name = choiceLabel(runsOn.choices, runsOn.worker);
  return runsOn.choices.find((c) => c.id === runsOn.worker)?.offline ? `${name} (offline)` : name;
}

/** What the bot gets, in the order of the fields: “Claude Code · This Mac · This project · No skills”. */
function summary(bot: NewBot): string {
  const { provider, scope, skills } = bot;
  const count = skills.selected.length;
  return [
    provider.adapters.find((a) => a.id === provider.adapter)?.name ?? (!provider.loading && 'No provider'),
    workerName(bot),
    scope && (scope.personal ? 'All my projects' : 'This project'),
    count === 0 ? 'No skills' : count === 1 ? '1 skill' : `${count} skills`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** One of the fields here keeps the bot from being created. */
function stopsCreate({ provider, runsOn, everyone, skills }: NewBot): boolean {
  if (!provider.loading && !provider.adapters.some((a) => a.id === provider.adapter)) return true;
  if (everyone ? !everyone.worker : runsOn.unavailable) return true;
  if (!skills.selected.length) return false;
  return !!skills.available.error || missingSkills(skills.selected, skills.available.skills).length > 0;
}

/** One line for the fields that start with a good answer. They unfold on a press, and while one of them is in the
 *  way. Once the person works in them they stay open. */
export function BotSetup({ bot }: { bot: NewBot }) {
  const { runsOn, everyone, scope, skills, busy } = bot;
  const id = useId();
  const [picked, setPicked] = useState<boolean>();
  const [stopped, setStopped] = useState(false);
  const stops = stopsCreate(bot);
  if (stops !== stopped) {
    setStopped(stops);
    if (stops) setPicked(undefined);
  }
  const open = picked ?? stops;
  const keepOpen = () => setPicked(true);
  return (
    <div className="grid gap-4">
      <button
        type="button"
        data-testid="bot-setup"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="flex max-w-full min-w-0 items-center gap-1.5 justify-self-start rounded-sm text-meta/5 text-muted-foreground hover:text-foreground focus-visible:focus-line"
        onClick={() => setPicked(!open)}
      >
        <FadeLabel>{summary(bot)}</FadeLabel>
        <ChevronRight aria-hidden className={cn('size-3 shrink-0', open && 'rotate-90')} />
      </button>
      {open && (
        <div id={id} className="grid gap-5" onFocus={keepOpen} onPointerDown={keepOpen}>
          <div className="grid gap-3">
            <ProviderField bot={bot} />
            <WorkerField bot={bot} />
            {scope && <BotScope {...scope} disabled={busy} worker={choiceLabel(runsOn.choices, runsOn.worker)} />}
          </div>
          <BotSkillsField
            selected={skills.selected}
            onChange={skills.setSelected}
            available={skills.available}
            note={everyone?.worker && `${everyone.worker.name} must have them too.`}
            disabled={busy}
          />
        </div>
      )}
    </div>
  );
}
