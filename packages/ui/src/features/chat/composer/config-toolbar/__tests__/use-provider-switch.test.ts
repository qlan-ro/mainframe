// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { useConfirmBridge } from '@/lib/confirm-bridge';

const { switchChatProvider, error } = vi.hoisted(() => ({ switchChatProvider: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/api/chats', () => ({ switchChatProvider }));
vi.mock('@/lib/toast', () => ({ mfToast: { error } }));

import { useProviderSwitch } from '../use-provider-switch';

const chat = { id: 'c1', adapterId: 'claude' } as Chat;
const toCodex = { adapterId: 'codex', model: 'pro' };
const scheduled = 'Claude has work scheduled in this session, and switching ends it: Check the build';

beforeEach(() => vi.clearAllMocks());

describe('a switch that would end scheduled work', () => {
  it.each([
    { answer: true, sent: [toCodex, { ...toCodex, endScheduled: true }] },
    { answer: false, sent: [toCodex] },
  ])('asks first and goes on only when the person agrees: $answer', async ({ answer, sent }) => {
    switchChatProvider.mockRejectedValueOnce(new ApiRequestError(scheduled, [], 409, 'scheduled_work'));
    switchChatProvider.mockResolvedValueOnce({ ...chat, adapterId: 'codex' });
    const settled = vi.fn();
    const { result } = renderHook(() => useProviderSwitch(chat, 31500));

    result.current(toCodex, settled);
    await waitFor(() => expect(useConfirmBridge.getState().pending?.body).toBe(scheduled));
    expect(settled).not.toHaveBeenCalled();
    useConfirmBridge.getState().resolve(answer);

    await waitFor(() => expect(settled).toHaveBeenCalledOnce());
    expect(switchChatProvider.mock.calls.map(([, , body]) => body)).toEqual(sent);
    expect(error).not.toHaveBeenCalled();
  });
});
