/** What the model control reads, and the picker's starting point. */
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { modelChoices } from '@/lib/cli-model';
import { displayEffort, effortOptions, EFFORT_META } from '@/lib/model-tuning';
import { modelReport } from './model-report';
import type { ModelMenuProps } from './model-picker/picker-props';

export interface ActiveModel {
  activeId: string;
  active: AdapterInfo | null;
  /** The provider's name: the trigger shows no dot, so its label carries it. */
  providerLabel: string;
  currentModelId: string;
  modelLabel: string;
  /** Null for a model with no effort axis, or while the effort is unknown. */
  effortLabel: string | null;
  /** What the provider last reported, when it differs from the next turn's model. */
  report: string | null;
  /** The menu's account of the provider's report. */
  reportDetail: string | null;
}

type ActiveModelInput = Pick<
  ModelMenuProps,
  'chat' | 'adapters' | 'adapter' | 'model' | 'nextModel' | 'runningModel' | 'showCurrentModel' | 'providerDefaults'
>;

export function activeModel({
  chat,
  adapters,
  adapter,
  model,
  nextModel = model,
  runningModel = null,
  showCurrentModel = false,
  providerDefaults,
}: ActiveModelInput): ActiveModel {
  const active = adapter ?? adapters.find((a) => a.installed) ?? adapters[0] ?? null;
  const currentModelId = model?.id ?? chat.model ?? '';
  const { report, reportDetail } = modelReport(
    nextModel,
    runningModel,
    active?.name ?? 'The provider',
    showCurrentModel,
  );
  const displayed = nextModel ?? { id: '', label: '' };
  const modelLabel =
    (nextModel && nextModel !== model ? nextModel.label : undefined) ??
    modelChoices(active, currentModelId).find((m) => m.id === currentModelId)?.label ??
    (currentModelId || (active?.name ?? ''));
  const effort =
    chat.sessionEffort || effortOptions(displayed).length > 0
      ? displayEffort(chat, displayed, providerDefaults).value
      : null;
  const effortLabel = effort ? EFFORT_META[effort].label : null;
  const activeId = chat.adapterId ?? active?.id ?? '';
  const providerLabel = adapters.find((a) => a.id === activeId)?.name ?? active?.name ?? activeId;
  return { activeId, active, providerLabel, currentModelId, modelLabel, effortLabel, report, reportDetail };
}
