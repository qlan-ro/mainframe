/**
 * The daemon calls `useComposerConfig` makes, faked, and the stores it reads, reset before each test.
 * Import it before anything that loads the hook, so its mocks are registered first.
 */
import { beforeEach, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api', () => ({
  getChatSegments: vi.fn().mockRejectedValue(new Error('HTTP 404')),
  getCliDefaults: vi.fn(),
  switchChatProvider: vi.fn(),
}));

vi.mock('../../../../lib/switch-provider', () => ({ switchProviderWithConfirm: vi.fn().mockResolvedValue(undefined) }));

vi.mock('../config-api', () => ({ patchChatConfig: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../../../lib/acp-session-config', () => ({ setChatOption: vi.fn().mockResolvedValue([]) }));

import { patchChatConfig } from '../config-api';
import { setChatOption } from '../../../../lib/acp-session-config';
import { useAdaptersStore } from '../../../../store/adapters';
import { useChatsStore } from '../../../../store/chats';
import { clearSessionConfig } from '../../../../store/session-config';

export const chat: Chat = {
  id: 'chat-1',
  adapterId: 'claude',
  projectId: 'proj-1',
  temporary: false,
  noProject: false,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  totalCost: 0,
  totalTokensInput: 0,
  totalTokensOutput: 0,
  lastContextTokensInput: 0,
};

export const mockedPatchChatConfig = vi.mocked(patchChatConfig);
/** `session/set_config_option` on the chat's own provider: (chat, configId, value). */
export const mockedSetChatOption = vi.mocked(setChatOption);

beforeEach(() => {
  mockedPatchChatConfig.mockClear();
  mockedSetChatOption.mockClear();
  useChatsStore.setState({ chats: [chat], processes: new Map() });
  useAdaptersStore.setState({ adapters: [] });
  clearSessionConfig();
});
