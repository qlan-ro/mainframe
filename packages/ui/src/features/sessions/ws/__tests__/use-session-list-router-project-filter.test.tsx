import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useSessionFilters } from '../../../../store/session-filters';
import { useSessionListRouter } from '../use-session-list-router';

const threads = {};
let threadItems: Array<{
  id: string;
  remoteId: string;
  custom: { projectId: string; noProject: boolean };
}>;

vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threads }),
  useAuiState: (select: (state: { threads: { mainThreadId: string; threadItems: typeof threadItems } }) => unknown) =>
    select({ threads: { mainThreadId: 'chat-A', threadItems } }),
}));

vi.mock('../../../../lib/daemon/ws-client', () => ({
  daemonWs: { connected: false, subscribeConnection: () => () => {} },
}));

vi.mock('../session-list-router', () => ({
  createSessionListRouter: () => ({ dispose: () => {} }),
}));

it.each([
  { name: 'another project', selected: ['orchard'], expected: [], projectId: 'atlas' },
  { name: 'the selected project', selected: ['atlas'], expected: ['atlas'], projectId: 'atlas' },
  {
    name: 'one of the selected projects',
    selected: ['orchard', 'atlas'],
    expected: ['orchard', 'atlas'],
    projectId: 'atlas',
  },
  {
    name: 'a persisted No project chat',
    selected: ['orchard'],
    expected: ['orchard'],
    projectId: 'mainframe-no-project',
  },
  { name: 'a project with no filter set', selected: [], expected: [], projectId: 'atlas' },
])('updates the project selection when activating $name', ({ selected, expected, projectId }) => {
  useSessionFilters.setState({ filterProjectIds: new Set(selected) });
  threadItems = [
    { id: 'chat-A', remoteId: 'chat-A', custom: { projectId, noProject: projectId === 'mainframe-no-project' } },
  ];

  renderHook(useSessionListRouter);

  expect([...useSessionFilters.getState().filterProjectIds]).toEqual(expected);
});
