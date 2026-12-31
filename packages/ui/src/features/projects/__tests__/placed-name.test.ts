// @vitest-environment jsdom
/** Two workers can have a chat of the same id, and two projects a bot of the same name. */
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { rowItem } from '../../sessions/__tests__/session-rows-fixture';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { conversationRows } from '../../palette/use-conversations';
import { useProjectsStore } from '@/store/projects';
import { useDirectory } from '../bot-listings';
import { useSessionName } from '../placed-name';

const atlas = { id: 'b', name: 'Atlas', coordinator: true, chatId: 'lead' };
const project = (id: string, name: string) => ({ id, name }) as Project;
const lead = { ...rowItem('lead', { projectId: 'p' }), title: 'Atlas' };

afterEach(() => {
  useDirectory.setState({ entries: new Map() });
  useProjectsStore.setState({ projects: [] });
  useWorkerSessions.setState({ workers: {} });
});

it('names a bot with the project it has on that worker, and any other session by its title', () => {
  useDirectory.setState({ entries: new Map([['p', { loading: false, data: { bots: [atlas] } as never }]]) });
  useProjectsStore.setState({ projects: [project('p', 'Northwind')] });
  const studio = { items: [], projects: [project('p', 'Garden')], bots: { lead: atlas }, online: true };
  useWorkerSessions.setState({ workers: { studio } as never });
  const { current: nameOf } = renderHook(useSessionName).result;
  expect(nameOf(lead)).toBe('Northwind / Atlas');
  expect(nameOf(lead, 'studio')).toBe('Garden / Atlas');
  expect(nameOf({ ...rowItem('fix', { projectId: 'p' }), title: 'Fix the parser' })).toBe('Fix the parser');

  const found = { session: lead, workerId: 'studio', snippet: 'Ship it', role: 'assistant' };
  const rows = conversationRows([found] as never, { term: 'ship', projects: new Map(), nameOf }, () => undefined);
  expect(rows[0]).toMatchObject({ title: 'Garden / Atlas' });
});
