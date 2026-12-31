// @vitest-environment jsdom
/** Which projects' bots load before the first paint: only the ones whose chats would read as sessions without them. */
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { openAfterFirstPaintForTests, resetAfterFirstPaint } from '@/lib/after-first-paint';
import { projectBots } from '@/lib/api/project-bots';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { recordWorker, useWorkerSessions, type WorkerBot } from '../../sessions/runtime/worker-sessions';
import type { SessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { resetBotDirectories } from '../bot-directory';
import { ProjectSources } from '../ProjectSources';

vi.mock('@/lib/api/project-bots', () => ({ projectBots: { list: vi.fn(() => new Promise(() => {})) } }));

const projects = ['a', 'b', 'c'].map((id) => ({ id, name: id }) as Project);
const item = (id: string, projectId: string) => ({ id, custom: { projectId } }) as unknown as SessionItem;
const asked = () => vi.mocked(projectBots.list).mock.calls.map(([, id]) => id);
const lastSeen = (items: SessionItem[], bot: Pick<WorkerBot, 'projectId' | 'chatId'>) =>
  recordWorker(getActiveDaemon().id, {
    items,
    projects,
    bots: { lead: { id: 'lead', name: 'Coordinator', coordinator: true, face: 'pip', ...bot } },
  });
const show = () =>
  render(
    <DaemonPortProvider port={1}>
      <ProjectSources projects={projects} />
    </DaemonPortProvider>,
  );

beforeEach(() => {
  vi.mocked(projectBots.list).mockClear();
  useWorkerSessions.setState({ workers: {} });
  resetBotDirectories();
  resetAfterFirstPaint();
});
afterEach(() => openAfterFirstPaintForTests());

it('loads a project with a known bot chat at once and the others after the first paint', () => {
  lastSeen([item('talk', 'b'), item('work', 'a')], { projectId: 'b', chatId: 'talk' });
  show();
  expect(asked()).toEqual(['b']);
  act(openAfterFirstPaintForTests);
  expect(asked()).toEqual(['b', 'a', 'c']);
});

it('holds nothing back when nothing is known', () => {
  show();
  expect(asked()).toEqual(['a', 'b', 'c']);
});
