/** The model that uses the apps for every chat, as the composer's model picker reads one. Pure. */
import {
  COMPUTER_USE_ADAPTERS,
  type AdapterInfo,
  type AdapterModel,
  type Chat,
  type ComputerModel,
} from '@qlan-ro/mainframe-types';

/** Mainframe's tools reach only these providers. Ultracode and adaptive thinking are not part of the choice. */
export function computerAdapters(adapters: readonly AdapterInfo[], chosen?: ComputerModel): AdapterInfo[] {
  const offered = (model: AdapterModel): AdapterModel => ({
    ...model,
    supportsUltracode: false,
    supportsAdaptiveThinking: false,
    supportsFast: chosen !== undefined && model.supportsFast,
  });
  return adapters
    .filter((adapter) => COMPUTER_USE_ADAPTERS.includes(adapter.id))
    .map((adapter) => ({ ...adapter, models: adapter.models.map(offered) }));
}

export interface ComputerModelStanding {
  /** Who gets the pictures. */
  receiver: string;
  /** Why the chats use their own model for now. */
  missing?: string;
}

/** The daemon's own rule (`computer_goal.rs`). Undefined until the adapters are known. */
export function standingOf(
  chosen: ComputerModel | undefined,
  adapters: readonly AdapterInfo[],
): ComputerModelStanding | undefined {
  if (!chosen || adapters.length === 0) return undefined;
  const adapter = adapters.find(({ id }) => id === chosen.adapterId);
  const receiver = adapter?.name ?? chosen.adapterId;
  if (!adapter?.installed) return { receiver, missing: `${receiver} isn’t available` };
  const model = adapter.models.find(({ id }) => id === chosen.model);
  if (!model && adapter.models.length > 0) return { receiver, missing: `${receiver} doesn’t offer ${chosen.model}` };
  return { receiver: model?.group ?? receiver };
}

/** `chosen` on another model: it keeps the effort and fast mode that one has too. */
export function withModel(chosen: ComputerModel, adapter: AdapterInfo | undefined, id: string): ComputerModel {
  const model = adapter?.models.find((candidate) => candidate.id === id);
  const { effort, fast } = chosen;
  return {
    adapterId: chosen.adapterId,
    model: id,
    ...(effort && model?.supportedEfforts?.includes(effort) && { effort }),
    ...(fast && model?.supportsFast && { fast }),
  };
}

/** The picker reads its choice from a chat. This one only carries it. */
export function pickerChat(chosen: ComputerModel | undefined, adapterId: string): Chat {
  return {
    id: 'computer-use-model',
    adapterId: chosen?.adapterId ?? adapterId,
    projectId: '',
    noProject: true,
    temporary: false,
    model: chosen?.model,
    effort: chosen?.effort ?? null,
    fast: chosen?.fast ?? false,
    status: 'active',
    createdAt: '',
    updatedAt: '',
    totalCost: 0,
    totalTokensInput: 0,
    totalTokensOutput: 0,
    lastContextTokensInput: 0,
  };
}
