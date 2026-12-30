/** The transcript page asks for a shared project's rules while a send of its own waits for them. */
import { beforeEach, expect, it, vi } from 'vitest';
import { renderTranscriptPage } from './transcript-page.test-utils';

const rules = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('../../../lib/project-rules', () => ({ projectRules: rules.read }));
vi.mock('../../../lib/open-push', () => ({ openPushedChat: vi.fn() }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/auth', () => ({
  getActiveDaemonTarget: async () => ({ baseUrl: 'https://worker.example/', token: 'token', label: 'Studio' }),
}));
vi.mock('../../../store/servers', () => ({
  activeServer: () => ({ id: 'north' }),
  useServersStore: { getState: () => ({ activeId: 'north' }) },
}));
vi.mock('./useNativeMessageActions', () => ({ useNativeMessageActions: () => vi.fn() }));
vi.mock('./session-lists', () => ({ receiveSessionLists: vi.fn() }));
vi.mock('../../../store/composer-drafts', () => ({
  composerDraftKey: () => 'draft',
  earlierSends: () => [],
  giveBackSends: vi.fn(),
}));
vi.mock('../../../store/composer-quote', () => ({ setComposerQuote: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

async function sending() {
  const page = renderTranscriptPage();
  await page.emit({ type: 'ready' });
  await vi.waitFor(() => expect(page.types()).toContain('init'));
  await page.ack('init');
  void page.request({ type: 'send', key: 'k1', text: 'Go on' });
  await vi.waitFor(() => expect(page.types()).toContain('send'));
  return page;
}

it('answers while the send is still under way', async () => {
  rules.read.mockResolvedValue({ projectInstructions: 'Use titles' });
  const page = await sending();
  await page.emit({ type: 'project-rules', id: '7', projectId: 'garden' });
  await vi.waitFor(() => expect(page.types()).toContain('project-rules'));
  expect(rules.read).toHaveBeenCalledWith({ id: 'north' }, 'garden');
  expect(page.written().at(-1)).toMatchObject({ id: '7', rules: { projectInstructions: 'Use titles' } });
});

it('passes on why the rules can’t be read', async () => {
  rules.read.mockRejectedValue(new Error('Couldn’t load the project instructions.'));
  const page = await sending();
  await page.emit({ type: 'project-rules', id: '8', projectId: 'garden' });
  await vi.waitFor(() => expect(page.types()).toContain('project-rules'));
  const answer = page.written().at(-1);
  expect(answer).toMatchObject({ id: '8', error: 'Couldn’t load the project instructions.' });
  expect(answer).not.toHaveProperty('rules');
});
