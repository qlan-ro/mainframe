import type { AdapterInfo, Chat } from '@qlan-ro/mainframe-types';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { resolveModel, selectedModel, withCliModel } from '@/lib/cli-model';
import { useCliModel } from '@/lib/use-cli-model';
import type { InheritedTuning } from './use-provider-defaults';

export function useSessionModel(
  port: number | null,
  catalog: AdapterInfo | null,
  chat: Chat | null,
  state: ChatThreadState | undefined,
  provider?: InheritedTuning,
  draft?: { cliModel?: string },
) {
  // A live session keeps the model it started with, whatever the provider default says since.
  const selectedId =
    chat?.model || (chat?.sessionEffort === undefined ? provider?.defaultModel : undefined) || undefined;
  const inherited = !selectedId || selectedId === 'default';
  const cliModel = useCliModel(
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
  );
  const configured = provider?.configuredModel;
  // A live session's next-turn model outranks the model its thread last reported.
  const running = chat?.sessionEffort === undefined ? cliModel : (configured ?? cliModel);
  const adapter = catalog ? withCliModel(catalog, inherited ? (draft?.cliModel ?? running ?? configured) : null) : null;
  const model = chat ? selectedModel(adapter, selectedId) : null;
  const runningModel = !draft && running ? resolveModel(catalog, running) : null;
  return { adapter, model, runningModel };
}
