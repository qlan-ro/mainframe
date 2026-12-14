import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useTranscriptFind } from './useTranscriptFind';

const document = 'http://127.0.0.1:39827/transcript.html';
const state = {
  version: 1 as const,
  type: 'find-state' as const,
  chatId: 'garden',
  available: true,
  open: true,
  query: 'lantern',
  current: 1,
  total: 3,
  loading: false,
  truncated: false,
};

it('sends find commands straight to the page and keeps its latest find state per page', () => {
  const injectJavaScript = vi.fn();
  const web = { current: { injectJavaScript } } as unknown as Parameters<typeof useTranscriptFind>[0];
  const { result, rerender } = renderHook(({ generation }) => useTranscriptFind(web, document, generation), {
    initialProps: { generation: 'first' },
  });

  result.current.command('garden', 'query', 'lantern');
  const script = injectJavaScript.mock.lastCall?.[0] as string;
  expect(script).toContain(`location.href === ${JSON.stringify(document)}`);
  expect(script).toContain('{"version":1,"type":"find","chatId":"garden","action":"query","query":"lantern"}');

  act(() => result.current.receive({ type: 'ready' }));
  expect(result.current.state).toBeNull();
  act(() => result.current.receive(state));
  expect(result.current.state).toEqual(state);

  rerender({ generation: 'second' });
  expect(result.current.state).toBeNull();
});
