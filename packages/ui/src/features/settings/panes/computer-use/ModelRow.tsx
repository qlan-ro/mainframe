/** Which model uses the apps: each chat's own, or one for all chats, picked as in the composer. */
import { FadeLabel } from '@/components/ui/fade-label';
import { useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { ComputerModel, EffortLevel } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { activeModel } from '@/features/chat/composer/config-toolbar/active-model';
import { ModelPicker } from '@/features/chat/composer/config-toolbar/model-picker/ModelPicker';
import { PickerPopover } from '@/features/chat/composer/config-toolbar/model-picker/PickerPopover';
import type { ModelPickerProps } from '@/features/chat/composer/config-toolbar/model-picker/picker-props';
import { cliConfiguresTuning } from '@/features/chat/composer/config-toolbar/use-provider-defaults';
import { updateGeneralSettings } from '@/lib/api/settings';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { selectedModel } from '@/lib/cli-model';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { saveErrorMessage } from '../shared/SaveError';
import { SettingRow } from '../shared/SettingRow';
import { computerAdapters, pickerChat, standingOf, withModel } from './computer-model';

const SAME = 'Same as the session';
const QUICK = 'Quick models do well here: Sonnet 5.6 or GPT-6 Luna, at low effort.';
const NOTE = (provider?: string) =>
  provider
    ? `Pick a model to let ${provider} use the apps for every session.`
    : 'The model you pick uses the apps for every session.';

const shown = () => useSettingsStore.getState().general.computerUse.model ?? null;

/** Shows a choice at once and saves the choices in order. If the one shown can't be saved, it goes back to the last saved one. */
function useComputerModel(port: number) {
  const chosen = useSettingsStore((s) => s.general.computerUse.model);
  const [error, setError] = useState<string | null>(null);
  /** The running saves, which end with the last saved choice. */
  const saves = useRef<Promise<ComputerModel | null> | null>(null);
  const choose = (model: ComputerModel | null) => {
    const { patchGeneral } = useSettingsStore.getState();
    const sameWorker = sameWorkerCheck();
    const save = async (saved: ComputerModel | null) => {
      if (!sameWorker()) return saved;
      try {
        await updateGeneralSettings(port, { computerUse: { model } });
        return model;
      } catch (e: unknown) {
        if (sameWorker() && shown() === model) {
          patchGeneral({ computerUse: { model: saved } });
          setError(saveErrorMessage(e));
        }
        return saved;
      }
    };
    const saving = (saves.current ?? Promise.resolve(shown())).then(save);
    saves.current = saving;
    void saving.then(() => {
      if (saves.current === saving) saves.current = null;
    });
    setError(null);
    patchGeneral({ computerUse: { model } });
  };
  return { chosen, choose, error };
}

/** What the composer's picker needs, reading and changing the choice in place of a chat. */
function usePickerMenu(
  chosen: ComputerModel | undefined,
  choose: (model: ComputerModel) => void,
): Omit<ModelPickerProps, 'onClose'> {
  const adapters = computerAdapters(useAdapters(), chosen);
  const chat = pickerChat(chosen, (adapters.find(({ installed }) => installed) ?? adapters[0])?.id ?? '');
  const adapter = adapters.find(({ id }) => id === chat.adapterId) ?? null;
  const saved = useSettingsStore((s) => s.providers[chat.adapterId]);
  const change = (next: Partial<ComputerModel>) => chosen && choose({ ...chosen, ...next });
  const pick = (adapterId: string, model: string, effort?: EffortLevel) => {
    const source = adapters.find(({ id }) => id === adapterId);
    const from = chosen?.adapterId === adapterId ? chosen : { adapterId, model };
    choose({ ...withModel(from, source, model), ...(effort && { effort }) });
  };
  return {
    chat,
    adapters,
    adapter,
    model: chosen ? selectedModel(adapter, chosen.model) : null,
    // Tiles browse, and only a pick changes the provider, as in a chat that runs.
    locked: true,
    onSwitchProvider: ({ adapterId, model, tuning }, onSettled) => {
      if (model) pick(adapterId, model, tuning?.effort ?? undefined);
      onSettled?.();
    },
    providerDefaults:
      cliConfiguresTuning(chat.adapterId) && !saved?.defaultEffort ? { ...saved, configuredEffort: 'unknown' } : saved,
    setAdapter: async () => {},
    setModel: (model, options) => {
      pick(chat.adapterId, model, options?.effort);
      options?.onSettled?.();
    },
    setEffort: (effort) => change({ effort: effort ?? undefined }),
    setFeature: (key, on) => key === 'fast' && change({ fast: on }),
  };
}

export function ModelRow({ port }: { port: number }) {
  const { chosen, choose, error } = useComputerModel(port);
  const [open, setOpen] = useState(false);
  const descriptionId = useId();
  const menu = usePickerMenu(chosen, choose);
  const missing = standingOf(chosen, menu.adapters)?.missing;
  const { modelLabel, effortLabel } = activeModel(menu);
  return (
    <SettingRow
      label="Model"
      description={missing ? `${missing}, so each session uses its own model.` : QUICK}
      descriptionId={descriptionId}
      error={error}
      testId="computer-use-model"
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            aria-haspopup="dialog"
            aria-label={`Model: ${chosen ? [modelLabel, effortLabel].filter(Boolean).join(' ') : SAME}`}
            aria-describedby={descriptionId}
            data-testid="computer-use-model-trigger"
            className="max-w-full min-w-0 shrink"
          >
            <FadeLabel>
              {chosen ? modelLabel : SAME}
              {chosen && effortLabel && <span className="ml-1 text-muted-foreground">{effortLabel}</span>}
            </FadeLabel>
            <ChevronDown aria-hidden className="text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PickerPopover
          side="bottom"
          align="end"
          aria-label="Model for Computer Use"
          data-testid="computer-use-model-popover"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <SameAsChat on={!chosen} onPick={() => choose(null)} />
          <ModelPicker {...menu} note={NOTE} onClose={() => setOpen(false)} />
        </PickerPopover>
      </Popover>
    </SettingRow>
  );
}

function SameAsChat({ on, onPick }: { on: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      data-testid="computer-use-model-same"
      onClick={onPick}
      className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-picker-hair px-3.5 text-left text-row font-medium text-picker-ink outline-none hover:bg-picker-lit focus-visible:focus-line-inset"
    >
      {SAME}
      {on && <Check aria-hidden className="size-4 text-picker-mark" />}
    </button>
  );
}
