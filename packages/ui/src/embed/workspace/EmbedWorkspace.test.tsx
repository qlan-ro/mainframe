/** The phone's Workspace, over a chat whose folder is a worktree. */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { installBridge } from '../native-bridge';
import { EmbedWorkspace } from './EmbedWorkspace';
import { useEmbedWorkspace } from './embed-workspace-store';

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  file: vi.fn(),
  listeners: new Set<(event: { type: string; chatId?: string }) => void>(),
}));
vi.mock('@/lib/api/html-previews', () => ({
  getHtmlPreviewStatus: mocks.status,
  getLiveHtmlUrl: async (_chat: string, call: string) => `http://daemon/live/${call}`,
}));
vi.mock('@/lib/api/workspace-html', () => ({ getWorkspaceHtmlPreview: mocks.file }));
vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => ({ projects: [] }) }));
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: object) => unknown) =>
    select({ state: { chatConfig: { id: 'chat', projectId: 'p', worktreePath: '/repo/wt' } } }),
}));
vi.mock('@/lib/daemon/ws-client', async (original) => {
  const { daemonWs } = await original<typeof import('@/lib/daemon/ws-client')>();
  vi.spyOn(daemonWs, 'onEvent').mockImplementation((listener) => {
    mocks.listeners.add(listener as never);
    return () => mocks.listeners.delete(listener as never);
  });
  return { daemonWs };
});

const post = vi.fn();
const reported = () => {
  const { chatId, open, tabs } = JSON.parse(post.mock.lastCall![0]);
  return { chatId, open, tabs };
};
const open = (path: string) => act(async () => emitSurfaceIntent({ type: 'open-file', path }));
const titles = () => screen.queryAllByTestId(/^embed-tab-/).map((tab) => tab.textContent);
const command = (message: object) => act(async () => window.mainframeTranscriptReceive!({ version: 1, ...message }));

function show(children: ReactNode = <EmbedWorkspace chatId="chat" />) {
  installBridge({ init: vi.fn(), openChat: vi.fn() });
  return render(children);
}

beforeEach(() => {
  post.mockReset();
  window.ReactNativeWebView = { postMessage: post };
  mocks.listeners.clear();
  mocks.status.mockReset().mockResolvedValue({ enabled: false, live: null });
  mocks.file
    .mockReset()
    .mockImplementation(async ({ path }) => ({ absolutePath: path, access: 'worktree', srcDoc: `<h1>${path}</h1>` }));
  useEmbedWorkspace.setState({ chats: {} });
});

it('opens each file once, however it is named, and tells the app what is shown', async () => {
  show();
  expect(reported()).toEqual({ chatId: 'chat', open: false, tabs: 0 });
  await open('/repo/wt/docs/a.html');
  await open('/repo/wt/b.htm');
  await open('docs/a.html');
  expect(titles()).toEqual(['a.html', 'b.htm']);
  expect(screen.getByTitle('a.html')).toBeVisible();
  expect(screen.getByTitle('b.htm')).not.toBeVisible();
  expect(reported()).toEqual({ chatId: 'chat', open: true, tabs: 2 });

  await open('notes.md');
  expect(titles()).toHaveLength(2);
});

it('returns to the chat and back on the app’s word, keeping the files as they were', async () => {
  show();
  await command({ type: 'workspace', chatId: 'chat', open: true });
  expect(reported()).toEqual({ chatId: 'chat', open: false, tabs: 0 });
  await open('a.html');
  const frame = screen.getByTitle('a.html');
  await command({ type: 'workspace', chatId: 'chat', open: false });
  expect(frame).not.toBeVisible();
  expect(reported()).toEqual({ chatId: 'chat', open: false, tabs: 1 });
  await command({ type: 'workspace', chatId: 'chat', open: true });
  expect(screen.getByTitle('a.html')).toBe(frame);
  expect(frame).toBeVisible();
});

it('moves to the neighbour of a closed file, and to the chat after the last one', async () => {
  show();
  for (const path of ['a.html', 'b.html', 'c.html']) await open(path);
  fireEvent.click(screen.getByTestId('embed-tab-b.html'));
  fireEvent.click(screen.getByRole('button', { name: 'Close b.html' }));
  expect(screen.getByTitle('c.html')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close a.html' }));
  expect(screen.getByTitle('c.html')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close c.html' }));
  expect(reported()).toEqual({ chatId: 'chat', open: false, tabs: 0 });
});

it('draws a file while it is written, then the saved one', async () => {
  mocks.status.mockResolvedValue({ enabled: false, live: { toolCallId: 'w', path: '/repo/wt/a.html' } });
  show();
  await open('a.html');
  expect(await screen.findByTestId('live-html-frame')).toHaveAttribute('src', 'http://daemon/live/w');
  expect(mocks.file).not.toHaveBeenCalled();
  expect(screen.getByRole('status', { name: 'Writing' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Reload a.html' })).toBeNull();
  mocks.status.mockResolvedValue({ enabled: false, live: null });
  await act(async () => mocks.listeners.forEach((send) => send({ type: 'chat.html_previews_changed' })));
  expect(screen.queryByTestId('live-html-frame')).toBeNull();
  expect(screen.getByTitle('a.html')).toHaveAttribute('srcdoc', expect.stringContaining('<h1>a.html</h1>'));
});

it('offers Retry for a file it cannot load, and reads an open one again on Reload', async () => {
  mocks.file.mockRejectedValueOnce(new Error('offline'));
  show();
  await open('a.html');
  expect(screen.getByRole('alert')).toBeVisible();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })));
  expect(screen.getByTitle('a.html')).toBeVisible();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reload a.html' })));
  expect(mocks.file).toHaveBeenCalledTimes(3);
});
