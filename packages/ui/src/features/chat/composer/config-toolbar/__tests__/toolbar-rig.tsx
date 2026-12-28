/**
 * Mounts the real `ComposerToolbar` with its hooks, menus and dialogs. Only the daemon calls and
 * the thread runtime are fakes. Import it before anything that loads the toolbar, so its mocks
 * are registered first.
 */
import { createRef, type ReactNode } from 'react';
import { beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { AdapterInfo, Chat } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAdaptersStore } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';

export const PORT = 31415;

/** What the thread runtime and the chat's controller report; set it before rendering. */
export const thread = { isRunning: false, messages: [] as unknown[] };
export const extras = {
  port: PORT,
  queued: {} as Record<string, unknown>,
  state: {
    chatId: 'chat-a',
    chatConfig: null as Chat | null,
    contextUsage: null as { percentage: number; totalTokens: number; maxTokens: number } | null,
    runState: { type: 'idle' },
  },
  reconcileModelResponse:
    vi.fn<(chatId: string, request: () => Promise<Chat | undefined>, onAccepted?: () => void) => Promise<void>>(),
};

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (selector: (s: { thread: typeof thread }) => unknown) => selector({ thread }),
}));
vi.mock('../../../runtime/chat-extras', () => ({ useChatExtras: () => ({ ...extras, state: { ...extras.state } }) }));
vi.mock('@/lib/api/chats', () => ({ setChatConfig: vi.fn(), switchChatProvider: vi.fn() }));
vi.mock('@/lib/daemon/acp-session-config', () => ({ setSessionOption: vi.fn(), applySetupConfig: vi.fn() }));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: vi.fn().mockResolvedValue({}) }));
vi.mock('@/lib/api/adapters', () => ({
  getAdapters: vi.fn(),
  getEffectiveModel: vi.fn(),
  getCliDefaults: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));

import { getCliDefaults, getEffectiveModel } from '@/lib/api/adapters';
import { setChatConfig, switchChatProvider } from '@/lib/api/chats';
import { setSessionOption } from '@/lib/daemon/acp-session-config';
import { mfToast } from '@/lib/toast';
import { ComposerToolbar, type ComposerToolbarHandle } from '../ComposerToolbar';

export const api = {
  /** `session/set_config_option` on the chat's connection: (adapterId, chatId, configId, value). */
  setOption: vi.mocked(setSessionOption),
  /** The record the controller reads again after a model switch settles. */
  rereadChat: vi.fn<(chatId: string) => Chat | undefined>(),
  setChatConfig: vi.mocked(setChatConfig),
  switchChatProvider: vi.mocked(switchChatProvider),
  getEffectiveModel: vi.mocked(getEffectiveModel),
  getCliDefaults: vi.mocked(getCliDefaults),
};
export const toastError = vi.mocked(mfToast.error);

export const CLAUDE: AdapterInfo = {
  id: 'claude',
  name: 'Claude',
  description: '',
  installed: true,
  capabilities: { planMode: false },
  models: [
    { id: 'sonnet', label: 'Sonnet 4.5', supportedEfforts: ['high', 'max'], supportsUltracode: true },
    { id: 'opus', label: 'Opus 5', supportedEfforts: ['high', 'max'], supportsUltracode: true },
  ],
};
export const CODEX: AdapterInfo = {
  ...CLAUDE,
  id: 'codex',
  name: 'Codex',
  models: [{ id: 'gpt', label: 'GPT', supportedEfforts: ['low', 'high'] }],
};

export function seedCatalog(...adapters: AdapterInfo[]) {
  useAdaptersStore.setState({ byId: Object.fromEntries(adapters.map((adapter) => [adapter.id, adapter])) });
}

export function makeChat(overrides: Partial<Chat> = {}): Chat {
  return {
    id: 'chat-a',
    adapterId: 'claude',
    projectId: 'proj-1',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    totalCost: 0,
    totalTokensInput: 0,
    totalTokensOutput: 0,
    lastContextTokensInput: 0,
    temporary: false,
    noProject: false,
    model: 'sonnet',
    effort: 'high',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  seedCatalog(CLAUDE);
  useSettingsStore.getState().loadProviders({});
  useUiPrefs.setState({ dontWarnOnTuningChange: false });
  Object.assign(thread, { isRunning: false, messages: [] });
  extras.queued = {};
  extras.state = { chatId: 'chat-a', chatConfig: null, contextUsage: null, runState: { type: 'idle' } };
  api.setChatConfig.mockReset();
  api.setOption.mockReset().mockResolvedValue([]);
  api.rereadChat.mockReset();
  api.switchChatProvider.mockReset();
  api.setChatConfig.mockResolvedValue(undefined as unknown as Chat);
  api.getEffectiveModel.mockReset().mockResolvedValue(null);
  api.getCliDefaults.mockReset().mockResolvedValue({ model: null, effort: null });
});

/** Renders the toolbar for `chat`; null is a chat whose config has not loaded. */
export function renderToolbar(
  chat: Partial<Chat> | null = {},
  variant: 'main' | 'side' = 'main',
  slots: { context?: ReactNode; actions?: ReactNode } = {},
) {
  const ref = createRef<ComposerToolbarHandle>();
  const ui = () => (
    <TooltipProvider>
      <ComposerToolbar ref={ref} variant={variant} {...slots} />
    </TooltipProvider>
  );
  if (chat) {
    extras.state.chatConfig = makeChat(chat);
    extras.state.chatId = extras.state.chatConfig.id;
  }
  const view = render(ui());
  /** The daemon's chat, as a `chat.updated` broadcast leaves it. */
  const broadcast = (next: Partial<Chat>) => {
    extras.state.chatConfig = makeChat(next);
    extras.state.chatId = extras.state.chatConfig.id;
    view.rerender(ui());
  };
  const rendered = extras.state.chatId;
  extras.reconcileModelResponse.mockImplementation(async (chatId, request, onAccepted) => {
    const sent = await request();
    onAccepted?.();
    const answer = sent ?? api.rereadChat(chatId);
    if (answer && chatId === rendered && extras.state.chatId === rendered) broadcast(answer);
  });
  return { ...view, broadcast, cyclePermission: () => act(() => ref.current!.cyclePermission()) };
}

export const modelTrigger = () => screen.getByTestId('composer-model-select');
export const modelRow = (id: string) => screen.getByTestId(`composer-model-select-option-${id}`);
export const providerTab = (id: string) => screen.getByTestId(`composer-adapter-select-option-${id}`);

export async function openModelMenu() {
  fireEvent.click(modelTrigger());
  return screen.findByTestId('composer-provider-model-popover');
}

export async function openPermissions() {
  fireEvent.click(screen.getByTestId('composer-permission-mode-select'));
  await screen.findByTestId('composer-permission-mode-select-option-default');
}

/** The names under the effort slider, low to high. */
export const effortNames = (within: HTMLElement = document.body) =>
  [
    ...within.querySelectorAll(
      '[data-testid^="composer-model-"][data-testid*="-effort-"][data-state]:not([data-slot])',
    ),
  ].map((name) => name.textContent);

/** A named stop under the effort slider: clicking it commits that level. */
export const effortStop = (model: string, level: string) =>
  screen.getByTestId(`composer-model-${model}-effort-${level}`);

/** A daemon answer the test settles by hand. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
