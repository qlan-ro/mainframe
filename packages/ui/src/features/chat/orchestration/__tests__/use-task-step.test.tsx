// @vitest-environment jsdom
/** The closed row of a running task says its latest step, at the cost of that step and not of the whole transcript. */
import { act, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const chat = vi.hoisted(() => ({ messages: [] as object[], listeners: new Set<() => void>() }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));
vi.mock('@/features/sessions/runtime/use-chat-controller', () => {
  const controller = {
    getState: () => ({ messages: chat.messages }),
    subscribeState: (listener: () => void) => (chat.listeners.add(listener), () => chat.listeners.delete(listener)),
    subscribeLive: () => () => {},
    holdActive: () => () => {},
  };
  return { useChatController: () => controller };
});

import { useTaskStep } from '../use-task-chat';

it('reads the newest reply alone, and draws again only when its step changed', () => {
  let older = 0;
  const old = Array.from({ length: 3000 }, (_, n) => ({
    role: 'assistant',
    id: `old-${n}`,
    get content() {
      older += 1;
      return [{ type: 'text', text: 'long ago' }];
    },
  }));
  const push = (...newest: object[]) => {
    chat.messages = [...old, ...newest];
    act(() => chat.listeners.forEach((listener) => listener()));
  };
  const reply = (text: string) => ({ role: 'assistant', id: 'now', content: [{ type: 'text', text }] });
  const drawn = vi.fn();
  const Row = () => (drawn(), (<p>{useTaskStep('task')}</p>));

  chat.messages = [...old, reply('Reading the plan')];
  render(<Row />);
  expect(screen.getByText('Reading the plan')).toBeVisible();
  const before = drawn.mock.calls.length;
  push(reply('Reading the plan'), { role: 'user', id: 'u', content: [{ type: 'text', text: 'and?' }] });
  expect(drawn).toHaveBeenCalledTimes(before);
  push(reply('Running the tests'));
  expect(screen.getByText('Running the tests')).toBeVisible();
  expect(older).toBe(0);
});
