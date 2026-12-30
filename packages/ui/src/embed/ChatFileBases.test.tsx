import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { ChatFileBases } from './ChatFileBases';

const chatConfig = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtrasSelector: (select: (extras: unknown) => unknown) =>
    select({ state: { chatConfig: chatConfig.current } }),
}));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [{ id: 'p1', path: '/legacy' }] }),
}));

it.each([
  ['the folder the chat is bound to', { projectId: 'p1', boundProjectPath: '/src/website' }, '/src/website'],
  ['the project path without one', { projectId: 'p1' }, '/legacy'],
])('resolves links from %s', (_name, chat, projectPath) => {
  chatConfig.current = chat;
  render(<ChatFileBases />);
  expect(useActiveBasesStore.getState().bases).toMatchObject({ projectPath });
});
