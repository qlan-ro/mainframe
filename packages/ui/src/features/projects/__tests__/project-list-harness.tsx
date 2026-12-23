/** The sidebar's project list over real rows and the real Virtuoso. jsdom lays nothing out, so a mock context supplies the sizes. */
import { useEffect } from 'react';
import { useAui } from '@assistant-ui/react';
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
  /** The project a new session is being written for. */
  draft?: string;
  /** The list measures its own rows, after `measureRows`. */
  measured?: boolean;
}

const projects = ['web', 'api'].map((id) => ({ id, name: id === 'web' ? 'Web' : 'Api', path: `/${id}` }) as Project);
const NOW = Date.now();
const NONE: LinkedTreeRow[] = [];
export const showBots = vi.fn();
export const DRAFT = { selected: true, onSelect: vi.fn(), onDiscard: vi.fn() };

/** Sends the first message of the thread on screen, which makes it a session. */
export const sendFirst = () => client.threads!.item('main').initialize();
const client: { threads?: ReturnType<typeof useAui>['threads'] } = {};
function Sender() {
  const { threads } = useAui();
  useEffect(() => void (client.threads = threads), [threads]);
  return null;
}

/** The first chat is the most recent. */
const itemsOf = (chats: Chats) =>
  Object.entries(chats).map(([id, custom], i) => rowItem(id, { updatedAt: NOW - i * 60_000, ...custom }));

function Linked({ rows }: { rows: LinkedTreeRow[] }) {
  usePublishLinkedChats('test', 'web', rows);
  return null;
}

/** Gives every element a size, so the list measures its rows as it does in a browser. */
export function measureRows() {
  class Observer {
    constructor(private readonly report: ResizeObserverCallback) {}
    observe(target: Element) {
      queueMicrotask(() => this.report([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver));
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(28);
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, 0, 300, this.hasAttribute('data-index') ? 28 : 900);
  });
}

const LAID_OUT = { viewportHeight: 900, itemHeight: 28 };
const scene = ({ chats, linked = NONE, offline = false, filtered = false, draft, measured = false }: Scene) => (
  <VirtuosoMockContext.Provider value={measured ? undefined : LAID_OUT}>
    <ConnectionStatusProvider value={{ state: offline ? 'disconnected' : 'connected', daemonStatus: '' }}>
      <SessionRowProviders>
        <Sender />
        <Linked rows={linked} />
        <SidebarScrollRegion>
          <ProjectTree
            projects={projects}
            groups={arrangeSessions(itemsOf(chats), 'recent', NOW, projects)}
            sort="recent"
            filtered={filtered}
            colorOf={() => 'blue'}
            showBots={showBots}
            draft={draft === undefined ? undefined : { ...DRAFT, model: { newThreadId: 'new', projectId: draft } }}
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
