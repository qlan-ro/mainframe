import type { AdapterInfo, AdapterModel, Chat } from '@qlan-ro/mainframe-types';
import { pickedFolder } from '@qlan-ro/mainframe-client-core/sessions/draft-config';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { resolveModel, selectedModel, withCliModel } from '@/lib/cli-model';
import { useCliModel } from '@/lib/use-cli-model';
import type { InheritedTuning } from './use-provider-defaults';

const UNKNOWN_MODEL: AdapterModel = { id: '', label: 'Model unknown' };

export function useSessionModel(
  port: number | null,
  catalog: AdapterInfo | null,
  chat: Chat | null,
  state: ChatThreadState | undefined,
  provider?: InheritedTuning,
  draft?: { cliModel?: string },
) {
  const live = !draft && chat?.sessionEffort !== undefined;
  const configured = provider?.configuredModel;
  // A live session keeps the model it started with, whatever the provider default says since.
  const selectedId = chat?.model || (live ? (configured ?? undefined) : provider?.defaultModel) || undefined;
  // Until Codex says which model its session holds, no row has the evidence to be checked.
  const unknown = live && !chat?.model && configured === null;
  const inherited = !selectedId || selectedId === 'default';
  const reported = useCliModel(
    port,
    draft && (!inherited || draft.cliModel) ? undefined : catalog?.id,
    chat?.projectId,
    draft ? undefined : chat?.id,
    JSON.stringify([
      selectedId,
      chat?.claudeSessionId,
      chat?.worktreePath,
      chat?.processState,
      state?.runState?.type,
      state?.loadState?.type,
    ]),
    draft && chat ? pickedFolder(chat) : undefined,
  );
  // Codex reads what its live session holds for the next turn; a CLI without that read reports it.
  const held = live ? (configured !== undefined ? configured : reported) : null;
  const cliSetting = draft ? (draft.cliModel ?? reported) : live ? held : (reported ?? configured);
  const adapter = catalog ? withCliModel(catalog, inherited ? cliSetting : null) : null;
  const model = chat && !unknown ? selectedModel(adapter, selectedId) : null;
  const nextModel = unknown ? UNKNOWN_MODEL : inherited && held ? resolveModel(catalog, held) : model;
  const runningModel = !draft && reported ? resolveModel(catalog, reported) : null;
  return { adapter, model, nextModel, runningModel };
}
