import { render } from '@testing-library/react';
import type { BotDirectory, Project } from '@qlan-ro/mainframe-types';
import { vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useAdaptersStore } from '@/store/adapters';
import { confirmWorkerBinding } from '../../../sessions/run-on/worker-bindings';
import { DaemonPortProvider } from '../../../sessions/runtime/daemon-port-context';
import { resetBotDirectories } from '../../bot-directory';
import { readPlacement, usePlacement } from '../../placement/placement-store';
import { useProjectSettings } from '../../project-settings-store';
import { ProjectSettingsPage } from '../ProjectSettingsPage';
import { coordinator, claude, finch, iris, listing } from './fixtures';

export interface Sent {
  worker: 'local' | 'studio';
  method: string;
  path: string;
  body?: unknown;
}

/** Two workers over HTTP: This Mac, which is active, and Studio, which is paired. */
export const net = {
  sent: [] as Sent[],
  bots: { local: listing(), studio: listing() } as Record<Sent['worker'], BotDirectory>,
  offline: false,
  started: false,
  /** Overrides an answer; undefined falls through to the usual one. */
  answer: (_: Sent): Response | undefined => undefined,
};
export const refuse = (status: number, error?: string) =>
  error ? Response.json({ success: false, error }, { status }) : new Response('', { status });
export const writes = () => net.sent.filter((r) => r.method !== 'GET');

function respond(request: Sent) {
  const data = (value: unknown) => Response.json({ success: true, data: value });
  const { path, worker } = request;
  if (path === '/api/projects/mainframe-no-project/bots') return data(listing());
  if (path.endsWith('/bots')) return data(net.bots[worker]);
  if (path.endsWith('/skills') || path === '/api/relay/unverified') return data([]);
  if (path.startsWith('/api/chats/'))
    return data({ id: 'home', projectId: 'p', totalTokensInput: net.started ? 12 : 0 });
  if (path === '/api/projects') return data([{ id: 'sp', name: 'Northwind' }]);
  return data({});
}

export function resetNet() {
  localStorage.clear();
  confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p', workerId: 'studio' }, 'sp');
  usePlacement.setState(readPlacement(), true);
  resetBotDirectories();
  useProjectSettings.setState({ projectId: 'p', tab: 'bots' });
  useAdaptersStore.setState({ byId: { claude } as never });
  setActiveDaemon({ id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null });
  Object.assign(net, {
    sent: [],
    bots: { local: listing(coordinator, iris), studio: listing(finch) },
    offline: false,
    started: false,
    answer: () => undefined,
  });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const { hostname, pathname } = new URL(url);
    const worker = hostname === 'studio.example' ? 'studio' : 'local';
    if (worker === 'studio' && net.offline) throw new TypeError('offline');
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const request: Sent = { worker, method: init?.method ?? 'GET', path: pathname, body };
    net.sent.push(request);
    return net.answer(request) ?? respond(request);
  });
}

export const project: Project = { id: 'p', name: 'Northwind', path: '/nw', createdAt: '', lastOpenedAt: '' };

export function showSettings() {
  return render(
    <DaemonPortProvider port={1}>
      <TooltipProvider>
        <ProjectSettingsPage project={project} />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
}
