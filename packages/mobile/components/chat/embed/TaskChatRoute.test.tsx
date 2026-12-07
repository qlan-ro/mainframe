import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ChatDetailScreen from '../../../app/chat/[chatId]';

const route = vi.hoisted(() => ({ sharedTranscript: true }));

vi.mock('expo-router', () => ({
  router: {},
  useFocusEffect: vi.fn(),
  useLocalSearchParams: () => ({ chatId: 'filtered-task', kind: 'task' }),
}));
vi.mock('../../../store/settings', () => ({
  useSettingsStore: (select: (state: typeof route) => boolean) => select(route),
}));
vi.mock('../../../store/chats', () => ({
  useChatsStore: (select: (state: object) => unknown) => select({ chats: [], runStates: new Map() }),
}));
vi.mock('../../../store/projects', () => ({
  useProjectsStore: (select: (state: object) => unknown) => select({ projects: [] }),
}));
vi.mock('../../../store/draft-session', () => ({
  DRAFT_CHAT_ID: 'draft',
  useDraftSessionStore: (select: (state: object) => unknown) => select({ config: {} }),
}));
vi.mock('../../../lib/transcript-bridge', () => ({ transcriptEmbedEnabled: true }));
vi.mock('../../../lib/api', () => ({}));
vi.mock('../../../lib/queued-messages', () => ({}));
vi.mock('../../../lib/send-message', () => ({}));
vi.mock('../../../lib/daemon-client', () => ({}));
vi.mock('../../../lib/acp/sessions', () => ({}));
vi.mock('../composer/config-api', () => ({}));
vi.mock('../ChatTranscript', () => ({ ChatTranscript: () => null }));
vi.mock('../Composer', () => ({ Composer: () => <div>Composer</div> }));
vi.mock('../ReadOnlyFooter', () => ({ ReadOnlyFooter: () => <div>Read-only task</div> }));
vi.mock('../../../hooks/useChatSession', () => ({ useChatInterrupt: vi.fn() }));
vi.mock('../../../hooks/useStopRun', () => ({ useStopRun: () => ({ isStopping: false, stop: vi.fn() }) }));
vi.mock('./EmbeddedChat', () => ({
  EmbeddedChat: ({ readOnly }: { readOnly: boolean }) => <div>{readOnly ? 'Read-only task' : 'Composer'}</div>,
}));

it.each([true, false])('keeps an absent task read-only with shared transcript set to %s', (enabled) => {
  route.sharedTranscript = enabled;
  render(<ChatDetailScreen />);
  expect(screen.getByText('Read-only task')).toBeVisible();
  expect(screen.queryByText('Composer')).toBeNull();
});
