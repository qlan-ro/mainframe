import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTranscriptBridge } from './useTranscriptBridge';

vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));
vi.mock('../../../lib/auth', () => ({
  getActiveBaseUrl: async () => 'https://daemon.example',
  getActiveToken: async () => 'fixture-token',
}));

const DOCUMENT = 'http://127.0.0.1:39827/transcript.html';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

type Props = { showRunningSteps: boolean; generation: string };

/** A transcript page for chat `first`, and every command the phone wrote to it. */
function page(showRunningSteps: boolean) {
  const hook = renderHook(
    ({ showRunningSteps, generation }: Props) =>
      useTranscriptBridge(DOCUMENT, 'first', 'light', 1, showRunningSteps, generation),
    { initialProps: { showRunningSteps, generation: 'page' } },
  );
  const injectJavaScript = vi.fn();
  hook.result.current.web.current = { injectJavaScript } as unknown as NonNullable<
    typeof hook.result.current.web.current
  >;
  const written = () =>
    injectJavaScript.mock.calls.map(([script]) =>
      JSON.parse(/mainframeTranscriptReceive\?\.\((.*)\); true;$/.exec(script)![1]),
    );
  const emit = (event: object) =>
    act(async () => void hook.result.current.receive(JSON.stringify({ version: 1, ...event })));
  return {
    written,
    emit,
    acknowledge: () => emit({ type: 'result', requestId: written().at(-1).requestId, ok: true }),
    change: (props: Props) => act(async () => hook.rerender(props)),
  };
}

it.each([true, false])('opens the chat with the viewer’s running-steps choice: %s', async (shown) => {
  const view = page(shown);
  await view.emit({ type: 'ready' });
  expect(view.written()).toEqual([
    expect.objectContaining({ type: 'init', config: expect.objectContaining({ showRunningSteps: shown }) }),
  ]);
});

it('sends a changed choice to the open page, without opening the chat again', async () => {
  const view = page(false);
  await view.emit({ type: 'ready' });
  await view.acknowledge();
  for (const showRunningSteps of [true, false]) {
    await view.change({ showRunningSteps, generation: 'page' });
    expect(view.written().at(-1)).toMatchObject({ type: 'preferences', showRunningSteps });
    await view.acknowledge();
  }
  expect(view.written().map(({ type }) => type)).toEqual(['init', 'preferences', 'preferences']);
});

it('opens a recovered page with the choice made while it loaded, and writes nothing else to it', async () => {
  const view = page(false);
  await view.emit({ type: 'ready' });
  await view.acknowledge();
  await view.change({ showRunningSteps: false, generation: 'reloaded' });
  await view.change({ showRunningSteps: true, generation: 'reloaded' });
  await view.emit({ type: 'ready' });
  expect(view.written().map(({ type }) => type)).toEqual(['init', 'init']);
  expect(view.written()[1].config.showRunningSteps).toBe(true);
});
