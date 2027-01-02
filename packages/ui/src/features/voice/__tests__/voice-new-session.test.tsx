// @vitest-environment jsdom
import {
  mount,
  openDraft,
  promptRequests,
  prompts,
  switchTo,
} from '../../sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { LiveConnectionEvents } from '@qlan-ro/mainframe-client-core/voice/ports';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { getDraftConfig } from '../../sessions/runtime/draft-config';
import { ComposerVoiceButton } from '../ComposerVoice';
import { connectLive } from '../platform/live-connection';
import { voiceApi } from '../voice-client';
import { useVoicePrefs } from '../voice-prefs';
import { voiceEngine } from '../voice-session';

vi.mock('../platform/live-connection');
vi.mock('../platform/recorder');
vi.mock('../voice-client', () => ({ voiceApi: { status: vi.fn(), startLive: vi.fn(), endLive: vi.fn() } }));

let live: LiveConnectionEvents;
const connection = { send: vi.fn(), setMicrophone: vi.fn(), stopPlayback: vi.fn(), close: vi.fn() };

async function talkInDraft() {
  vi.mocked(voiceApi.status).mockResolvedValue({ hasKey: true } as never);
  vi.mocked(voiceApi.endLive).mockResolvedValue();
  vi.mocked(connectLive).mockImplementation(async (events) => ((live = events), connection));
  useVoicePrefs.setState({ agreed: true });
  mount(<ComposerVoiceButton live />);
  const draft = await openDraft();
  await userEvent.click(screen.getByTestId('chat-composer-live'));
  await waitFor(() => expect(voiceEngine.getSnapshot().phase).toBe('listening'));
  return draft;
}

function say(delta: string) {
  act(() => {
    live.message({ type: 'session.input_transcript.delta', event_id: 'e1', delta, start_ms: 10, end_ms: 20 });
    live.message({ type: 'session.delegation.created', delegation: { id: 'd1', target: 'client' }, offset_ms: 30 });
  });
}

afterEach(() => act(() => voiceEngine.end()));

it('sends to the new session voice was started in, also after another session was opened', async () => {
  const draft = await talkInDraft();
  await switchTo('chat-9');
  expect(getDraftConfig(draft)).toMatchObject({ projectId: 'p1' });
  say('Run the tests');
  await waitFor(() => expect(prompts()).toEqual(['Run the tests']), { timeout: 3_000 });
  expect(createAcpSession).toHaveBeenCalledTimes(1);
  const created = await vi.mocked(createAcpSession).mock.results[0]!.value;
  expect(promptRequests()[0]!.sessionId).toBe(created.id);
});

it('lets an empty new session go again once voice has ended', async () => {
  const draft = await talkInDraft();
  await act(() => voiceEngine.end());
  await switchTo('chat-9');
  expect(getDraftConfig(draft)).toBeUndefined();
});
