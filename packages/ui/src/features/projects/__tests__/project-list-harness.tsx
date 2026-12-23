/** The sidebar's project list over real rows and the real Virtuoso. jsdom lays nothing out, so a mock context supplies the sizes. */
import { act, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { VirtuosoMockContext } from 'react-virtuoso';
import type { Project } from '@qlan-ro/mainframe-types';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { rowItem, SessionRowProviders } from '../../sessions/__tests__/session-rows-fixture';
import { usePublishLinkedChats } from '../../sessions/sidebar/linked-chats';
import type { SessionCustom } from '../../sessions/view-model/chat-to-thread-custom';
import { arrangeSessions } from '../../sessions/view-model/group-sessions';
import type { LinkedTreeRow } from '../project-tree';
import { ProjectTree } from '../ProjectTree';

type Chats = Record<string, Partial<SessionCustom>>;
interface Scene {
  chats: Chats;
  linked?: LinkedTreeRow[];
  offline?: boolean;
  filtered?: boolean;
}

const projects = ['web', 'api'].map((id) => ({ id, name: id === 'web' ? 'Web' : 'Api', path: `/${id}` }) as Project);
const NOW = Date.now();
const NONE: LinkedTreeRow[] = [];
export const showBots = vi.fn();

/** The first chat is the most recent. */
const itemsOf = (chats: Chats) =>
  Object.entries(chats).map(([id, custom], i) => rowItem(id, { updatedAt: NOW - i * 60_000, ...custom }));

function Linked({ rows }: { rows: LinkedTreeRow[] }) {
  usePublishLinkedChats('test', 'web', rows);
  return null;
}

const scene = ({ chats, linked = NONE, offline = false, filtered = false }: Scene) => (
  <VirtuosoMockContext.Provider value={{ viewportHeight: 900, itemHeight: 28 }}>
    <ConnectionStatusProvider value={{ state: offline ? 'disconnected' : 'connected', daemonStatus: '' }}>
      <SessionRowProviders>
        <Linked rows={linked} />
        <SidebarScrollRegion>
          <ProjectTree
            projects={projects}
            groups={arrangeSessions(itemsOf(chats), 'recent', NOW, projects)}
            sort="recent"
            filtered={filtered}
            colorOf={() => 'blue'}
            showBots={showBots}
          />
        </SidebarScrollRegion>
      </SessionRowProviders>
    </ConnectionStatusProvider>
  </VirtuosoMockContext.Provider>
);

export async function show(first: Scene) {
  const view = render(scene(first));
  await screen.findByTestId('project-home-web');
  return { update: (next: Scene) => act(async () => view.rerender(scene(next))) };
}

export const listed = () => screen.queryAllByTestId('sessions-row').map((el) => el.dataset.chatId);
