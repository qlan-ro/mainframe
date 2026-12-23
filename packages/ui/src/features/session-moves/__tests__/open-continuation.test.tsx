// @vitest-environment jsdom
import {
  chatList,
  fill,
  LOCAL,
  main,
  openDraft,
  openSession,
  PROSE,
  REMOTE,
  state,
  switchTo,
  visit,
} from '../../sessions/new-thread/__tests__/draft-switch-fixture';
import type { Chat } from '@qlan-ro/mainframe-types';
import { act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const activate = vi.hoisted(() => vi.fn(async () => ({ id: 'chat-9' })));
vi.mock('../destinations', () => ({
  linkDestination: async () => ({ id: REMOTE.id, label: REMOTE.label }),
  connectDestination: async () => ({
    linkId: 'worker:remote',
    label: REMOTE.label,
    target: REMOTE,
    moves: { activate },
    close: () => undefined,
  }),
}));

import { openContinuation } from '../open-continuation';

const link = { workerId: 'worker:remote', projectId: 'p', moveId: 'm', fingerprint: 'f' };

beforeEach(() => {
  vi.stubGlobal('fetch', async () => Response.json({ success: true, data: [] }));
});

it('takes the unsent message of a moved chat along to the chat that continues it', async () => {
  chatList.mockResolvedValue(['chat-8', 'chat-9'].map((id) => ({ id, title: id, projectId: 'p1' }) as Chat));
  await openDraft();
  await openSession('chat-8');
  await fill();
  await act(async () => openContinuation(link, { id: 'chat-8', projectId: 'p1' }, switchTo));
  await openSession('chat-9');
  // The code note points into the checkout the chat left.
  expect(state()).toMatchObject({ daemon: REMOTE.id, main: 'chat-9', prose: PROSE, items: [] });

  await visit(LOCAL);
  await openSession('chat-8');
  expect(main()).toBe('chat-8');
  expect(state()).toMatchObject({ prose: { text: '', files: [] }, items: [] });
});
