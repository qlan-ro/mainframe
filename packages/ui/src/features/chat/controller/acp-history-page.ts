import type { HistoryPageResult } from '@qlan-ro/mainframe-types';
import { useUiPrefs } from '@/store/ui-prefs';
import { noteScrollTrace } from '../thread/scroll-trace-events';
import type { HistoryLoadState } from './acp-history';
import type { AcpSessionClientPort } from './acp-session-attachment-types';

interface PageHost {
  chatId(): string;
  client(): AcpSessionClientPort;
  active(): boolean;
  prepend(page: HistoryPageResult): void;
}

interface Paging {
  state(): HistoryLoadState;
  generation(): number;
  update(state: HistoryLoadState): void;
  adoptFloor(page: HistoryPageResult): void;
}

const PAGE_ERROR = 'Could not load earlier messages';

export async function pageLiveHistory(host: PageHost, paging: Paging, untilItemId?: string): Promise<boolean> {
  const client = host.client();
  if (!client.historyPage) return false;
  const generation = paging.generation();
  const connection = client.connectionGeneration;
  const current = () =>
    generation === paging.generation() && client === host.client() && connection === client.connectionGeneration;
  noteScrollTrace(host.chatId(), 'history.request');
  paging.update({ ...paging.state(), loading: true, error: undefined });
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      let stale = false;
      await client.historyPage(
        {
          sessionId: host.chatId(),
          before: paging.state().floorItemId!,
          turns: useUiPrefs.getState().historyTurns,
          ...(untilItemId ? { untilItemId } : {}),
        },
        (page) => {
          if (!current() || !host.active()) return;
          stale = page.stale === true;
          if (stale) {
            paging.adoptFloor(page);
            return;
          }
          host.prepend(page);
          paging.update({
            hasMore: page.hasMore,
            floorItemId: page.floorItemId,
            contextItemIds: page.contextItemIds ?? paging.state().contextItemIds,
            loading: false,
          });
        },
      );
      if (!current()) return false;
      if (!stale) return true;
    }
    paging.update({ ...paging.state(), loading: false, error: PAGE_ERROR });
    return false;
  } catch (error) {
    if (generation === paging.generation()) {
      paging.update({ ...paging.state(), error: error instanceof Error ? error.message : PAGE_ERROR });
    }
    throw error;
  } finally {
    if (generation === paging.generation() && paging.state().loading) {
      paging.update({ ...paging.state(), loading: false });
    }
  }
}
