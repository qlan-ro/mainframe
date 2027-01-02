import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { emitUserSent } from '@/features/chat/controller/user-sent';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { usePageSplit } from '@/store/page-split';
import { useProjectSettings } from '../project-settings-store';
import { app, bot, directory, fake } from './home-harness';

let width = 1200;
const observers = new Set<() => void>();
const resized = () => observers.forEach((report) => report());
beforeEach(() => {
  width = 1200;
  observers.clear();
  usePageSplit.setState({ chatWidth: 548 });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, width, 800));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(report: (entries: object[]) => void) {
        observers.add(() => report([{ contentRect: { width } }]));
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  useProjectSettings.setState({ projectId: undefined, botKey: undefined });
  useFindInChatStore.getState().close();
});

const overview = () => screen.findByRole('region', { name: 'Project overview', hidden: true });
const toggle = () => screen.getByRole('button', { name: 'Overview' });
/** By test id: once the Overview has loaded, its bot list holds a button of the same name. */
const header = () => screen.getByTestId('chat-header-bot');
async function openNarrow() {
  width = 700;
  render(app());
  const page = await overview();
  expect(page.closest('[inert]')).not.toBeNull();
  await userEvent.click(toggle());
  expect(page.closest('[inert]')).toBeNull();
  return page;
}

it('shows the Overview beside the chat, and keeps the width the person gives the chat', async () => {
  render(app());
  expect((await overview()).closest('[inert]')).toBeNull();
  expect(screen.getByLabelText('Message')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Overview' })).toBeNull();
  const divider = screen.getByRole('separator', { name: 'Resize the chat' });
  fireEvent.keyDown(divider, { key: 'ArrowLeft' });
  expect(usePageSplit.getState().chatWidth).toBe(572);
  for (let i = 0; i < 40; i++) fireEvent.keyDown(divider, { key: 'ArrowLeft' });
  expect(usePageSplit.getState().chatWidth).toBe(800);
});

it('leaves only the chat where both don’t fit, and loses neither the draft nor the page’s place', async () => {
  render(app());
  const page = await overview();
  const box = screen.getByLabelText('Message');
  await userEvent.type(box, 'Half a thought');
  page.scrollTop = 120;
  width = 700;
  act(() => resized());
  expect(page.closest('[inert]')).not.toBeNull();
  expect(screen.queryByRole('separator', { name: 'Resize the chat' })).toBeNull();
  await userEvent.click(toggle());
  expect(await overview()).toBe(page);
  expect(page.scrollTop).toBe(120);
  expect(screen.getByLabelText('Message')).toBe(box);
  expect(box).toHaveValue('Half a thought');
});

it.each<[string, () => void | Promise<void>, boolean]>([
  ['Escape', () => userEvent.keyboard('{Escape}'), false],
  ['a press in the chat', () => userEvent.click(screen.getByLabelText('Message')), false],
  ['its own button', () => userEvent.click(toggle()), false],
  ['Find', () => act(() => useFindInChatStore.getState().open()), false],
  ['a message sent here', () => act(() => emitUserSent([fake.chat])), false],
  ['a message sent elsewhere', () => act(() => emitUserSent(['another-chat'])), true],
])('sends the Overview away from over the chat with %s', async (_name, leave, stays) => {
  await openNarrow();
  await leave();
  expect(toggle()).toHaveAttribute('aria-expanded', String(stays));
});

it('gives the focus back to its button on Escape', async () => {
  await openNarrow();
  screen.getByRole('button', { name: 'All artifacts' }).focus();
  await userEvent.keyboard('{Escape}');
  expect(toggle()).toHaveFocus();
});

it('opens the coordinator’s memory and Find from its name', async () => {
  render(app());
  await overview();
  await userEvent.click(header());
  await userEvent.click(screen.getByRole('menuitem', { name: 'Find in chat' }));
  expect(useFindInChatStore.getState().isOpen).toBe(true);
  await userEvent.click(header());
  await userEvent.click(screen.getByRole('menuitem', { name: 'Memory and instructions' }));
  expect(useProjectSettings.getState()).toMatchObject({ projectId: 'p', tab: 'bots', botKey: 'own:coordinator' });
});

it('opens Home’s memory from the assistant’s name', async () => {
  fake.chat = 'scratch-assistant';
  const assistant = { ...bot, coordinator: true, chatId: fake.chat, name: 'Personal assistant' };
  fake.list.mockResolvedValue({ ...directory, bots: [assistant] });
  render(app());
  expect(await screen.findByRole('region', { name: 'Home' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Personal assistant' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Memory' }));
  expect(await screen.findByRole('dialog', { name: 'Memory' })).toBeVisible();
});

it('leaves the project’s settings for the Overview and for Find', async () => {
  width = 700;
  render(app());
  await overview();
  act(() => useProjectSettings.getState().open('p'));
  await userEvent.click(toggle());
  expect(useProjectSettings.getState().projectId).toBeUndefined();
  expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  act(() => useProjectSettings.getState().open('p'));
  await userEvent.click(header());
  await userEvent.click(screen.getByRole('menuitem', { name: 'Find in chat' }));
  expect(useProjectSettings.getState().projectId).toBeUndefined();
});
