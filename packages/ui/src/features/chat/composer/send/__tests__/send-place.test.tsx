import {
  aui,
  flush,
  mount,
  openDraft,
  prompts,
  send,
  switchTo,
  text,
  type,
} from '../../../../sessions/runtime/__tests__/sessions-runtime-fixture';
import { act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { getFileForView } from '@/lib/api/files';
import { usePlaceDraftNotes } from '@/features/review/use-place-draft-notes';
import { patchDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useDraftContent } from '../../draft-content/draft-content-store';

vi.mock('@/lib/api/files', () => ({ getFileForView: vi.fn() }));

function Check() {
  usePlaceDraftNotes(true);
  return null;
}

it.each<[string, (id: string) => Promise<void>]>([
  [
    'the folder changes',
    async (id) => {
      act(() => patchDraftConfig(id, { boundProjectPath: '/elsewhere' }));
    },
  ],
  [
    'typing continues',
    async () => {
      await type('still writing');
    },
  ],
  [
    'a round trip to a different session',
    async (id) => {
      await switchTo('chat-9');
      await switchTo(id);
    },
  ],
])('does not send after %s while checking a comment', async (_, change) => {
  const file = { content: 'a' } as Awaited<ReturnType<typeof getFileForView>>;
  vi.mocked(getFileForView).mockResolvedValue(file);
  mount(<Check />);
  const id = await openDraft();
  await type('first');
  const range = { startLine: 1, endLine: 1 };
  act(() =>
    useDraftContent
      .getState()
      .add(id, [
        { kind: 'code', filePath: 'a', lineContent: 'a', note: 'why', ...range, anchor: { ...range, source: 'a' } },
      ]),
  );
  await flush();
  let resolve!: () => void;
  vi.mocked(getFileForView).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = () => done(file);
      }),
  );
  await send();
  expect(resolve).toBeDefined();
  await change(id);
  const before = text();
  await act(async () => resolve());
  await flush();
  expect(prompts()).toEqual([]);
  expect(aui().threads.getState().mainThreadId).toBe(id);
  expect(text()).toBe(before);
});
