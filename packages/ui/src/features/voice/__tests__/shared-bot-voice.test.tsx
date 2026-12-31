// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  CloudError,
  type CloudApi,
  type CloudProject,
  type CloudRequest,
} from '@qlan-ro/mainframe-client-core/api/cloud';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useCloudAccount } from '@/features/cloud/account';
import { BotComposer } from '@/features/shared-bots/BotComposer';
import { setDraft } from '@/features/shared-bots/drafts';
import { connectBot } from '@/features/shared-bots/gateway';
import { connectLive } from '../platform/live-connection';
import { startRecording } from '../platform/recorder';
import { sharedBotSubject } from '../shared-bot-subject';
import { useSharedBotVoice } from '../SharedBotVoice';
import { voiceApi } from '../voice-client';
import { VOICE_DEFAULTS, useVoicePrefs } from '../voice-prefs';
import { useVoiceUi, voiceEngine } from '../voice-session';
import { VoiceHost } from '../VoiceHost';

vi.mock('../platform/live-connection');
vi.mock('../platform/recorder');
vi.mock('../platform/system-speech', () => ({
  SystemSpeech: class {
    read = (text: string) => (spoken.push(text), Promise.resolve());
    stop = () => {};
  },
}));
vi.mock('../voice-client');
vi.mock('@/features/shared-bots/gateway', () => ({ connectBot: vi.fn() }));
vi.mock('@/features/shared-bots/endpoint', () => ({ botOrigin: () => 'https://bot.example.test' }));

const spoken = vi.hoisted(() => [] as string[]);
const DRAFT = JSON.stringify(['u2', 'north', 'mem-olivia', 'designer']);
const bot = {
  id: 'designer',
  projectId: 'north',
  name: 'Designer',
  workerName: 'Build server',
  audienceRevision: 1,
} as SharedBot;

let allowed: boolean;
let rows: object[];
let running: boolean;
let permission: object | undefined;
const typed = vi.fn(async () => {});
const send = vi.fn(async (_message: object) => ({ id: 's1' }));

function scope(role: CloudProject['role'] = 'member') {
  const transport = async ({ path }: CloudRequest) => ({
    status: 200,
    body: { data: path.endsWith('/settings') ? { sharedBotVoice: allowed, revision: 1 } : [bot] },
  });
  const account = {
    profile: { id: 'u2', name: 'Olivia' },
    api: {} as CloudApi,
    signal: new AbortController().signal,
    transport,
  };
  const project: CloudProject = {
    id: 'north',
    name: 'Northwind',
    membershipId: 'mem-olivia',
    role,
    coordinatorName: null,
    coordinatorRevision: 0,
  };
  return { account, project };
}

function Chat({ in: context }: { in: ReturnType<typeof scope> }) {
  const voice = useSharedBotVoice(context, 'p1', bot);
  return (
    <TooltipProvider>
      <BotComposer
        draft={DRAFT}
        botName="Designer"
        readers="Everyone with access to Build server"
        busy={false}
        send={typed}
        stop={async () => undefined}
        voice={voice}
      />
      <VoiceHost />
    </TooltipProvider>
  );
}

const box = () => screen.getByTestId<HTMLTextAreaElement>('shared-bot-input');
const button = () => screen.findByRole('button', { name: 'Dictate a message' });
const status = {
  hasKey: true,
  activeSessionId: null,
  liveLimitMs: 1,
  maxRecordingBytes: 1,
  maxRecordingMs: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  spoken.length = 0;
  allowed = true;
  rows = [];
  running = false;
  permission = undefined;
  useVoicePrefs.setState({ ...VOICE_DEFAULTS, agreed: true });
  vi.mocked(voiceApi.status).mockResolvedValue(status);
  vi.mocked(voiceApi.transcribe).mockResolvedValue({ text: 'Which blue do we use?' });
  vi.mocked(startRecording).mockResolvedValue({
    stop: async () => ({ audio: 'aGk=', mediaType: 'audio/mp4', durationMs: 900 }),
    cancel: async () => {},
  });
  vi.mocked(connectBot).mockImplementation(
    () =>
      ({
        sessions: async () => [{ id: 's1', kind: 'direct', membershipId: 'mem-olivia' }],
        session: async () => ({ id: 's1', running, rows, permission }),
        send,
        stop: vi.fn(),
        close: vi.fn(),
      }) as unknown as ReturnType<typeof connectBot>,
  );
});

afterEach(async () => {
  await act(() => voiceEngine.end());
  cleanup();
  setDraft(DRAFT, '');
  useVoiceUi.setState({ subject: null, caption: null, drafts: {}, setup: null, focus: null });
});

it.each([
  ['member', 'The project’s owner has not allowed voice with shared bots.'],
  ['owner', 'Voice with shared bots is off. You can allow it in the project’s settings.'],
] as const)('tells the %s in one line why voice is off, and starts nothing', async (role, reason) => {
  allowed = false;
  render(<Chat in={scope(role)} />);
  await waitFor(async () => expect((await button()).getAttribute('aria-disabled')).toBe('true'));
  act(() => screen.getByTestId('shared-bot-voice').focus());
  expect((await screen.findByRole('tooltip')).textContent).toBe(reason);
  await userEvent.click(await button());
  expect(voiceApi.status).not.toHaveBeenCalled();
  expect(voiceEngine.getSnapshot().phase).toBe('off');
});

it('asks Cloud again at the start, so a setting turned off meanwhile still counts', async () => {
  render(<Chat in={scope()} />);
  await button();
  allowed = false;
  await userEvent.click(await button());
  await waitFor(() => expect(voiceEngine.getSnapshot().ended).toBe('not-allowed'));
  expect(startRecording).not.toHaveBeenCalled();
  expect(connectLive).not.toHaveBeenCalled();
});

it('names the readers, keeps spoken words in the box until Send, and reads the answer', async () => {
  render(<Chat in={scope()} />);
  act(() => setDraft(DRAFT, 'Hello team.'));
  await userEvent.click(await button());
  expect((await screen.findByTestId('voice-audience')).textContent).toMatch(/Everyone with access to Build server/);
  expect(screen.queryByTestId('shared-bot-audience')).toBeNull();
  await userEvent.click(screen.getByTestId('voice-talk'));
  await userEvent.click(screen.getByTestId('voice-talk'));
  await waitFor(() => expect(box().value).toBe('Hello team.\n\nWhich blue do we use?'));
  expect(send).not.toHaveBeenCalled();

  rows = [
    { id: 'r1', role: 'user', text: 'Hello team.\n\nWhich blue do we use?', complete: true },
    { id: 'r2', role: 'assistant', text: 'The dark one.', complete: true },
  ];
  await userEvent.click(screen.getByTestId('shared-bot-send'));
  await waitFor(() => expect(spoken).toEqual(['The dark one.']));
  expect(send).toHaveBeenCalledOnce();
  expect(typed).not.toHaveBeenCalled();
  expect(box().value).toBe('');
});

it('keeps the keyboard on Talk while it records, transcribes and discards', async () => {
  render(<Chat in={scope()} />);
  await userEvent.click(await button());
  await waitFor(() => expect(voiceEngine.getSnapshot().phase).toBe('ready'));
  const talk = screen.getByTestId('voice-talk');
  act(() => talk.focus());
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(talk).toHaveTextContent('Finish dictation'));
  expect(talk).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(box().value).toBe('Which blue do we use?'));
  expect(talk).toHaveFocus();

  await userEvent.keyboard('{Enter}');
  act(() => screen.getByTestId('voice-discard').focus());
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(screen.queryByTestId('voice-discard')).toBeNull());
  expect(talk).toHaveFocus();
});

it('gives the words back when the bot is busy, and leaves voice on', async () => {
  render(<Chat in={scope()} />);
  await userEvent.click(await button());
  await screen.findByTestId('voice-audience');
  await act(async () => {});
  send.mockRejectedValueOnce(new CloudError(409, 'busy', 'Designer is busy.'));
  await userEvent.type(box(), 'And the logo?{Enter}');
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  await waitFor(() => expect(box().value).toBe('And the logo?'));
  expect(voiceEngine.getSnapshot().phase).not.toBe('off');
});

it('leaves the focus in the message box when typing starts before the panel takes it', async () => {
  const frames = new Map<number, FrameRequestCallback>();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => frames.set(frames.size + 1, run).size);
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => void frames.delete(id));
  render(<Chat in={scope()} />);
  await userEvent.click(await button());
  await screen.findByTestId('voice-panel');
  await userEvent.type(box(), 'And');
  act(() => frames.forEach((run) => run(0)));
  vi.mocked(window.requestAnimationFrame).mockRestore();
  vi.mocked(window.cancelAnimationFrame).mockRestore();
  expect(box()).toHaveFocus();
});

it('sends typed words the ordinary way while voice waits for an approval', async () => {
  permission = { id: 'p1', toolName: 'Bash' };
  render(<Chat in={scope()} />);
  await userEvent.click(await button());
  await waitFor(() => expect(voiceEngine.getSnapshot().phase).toBe('needs-you'));
  await userEvent.type(box(), 'And the logo?{Enter}');
  await waitFor(() => expect(typed).toHaveBeenCalledWith('And the logo?', expect.any(String)));
  expect(send).not.toHaveBeenCalled();
  expect(box().value).toBe('');
});

it('ends voice when the person signs out of Cloud', async () => {
  const context = scope();
  act(() => useCloudAccount.setState({ account: context.account }));
  render(<Chat in={context} />);
  await userEvent.click(await button());
  await screen.findByTestId('voice-audience');
  await act(async () => useCloudAccount.setState({ account: null }));
  expect(voiceEngine.getSnapshot().phase).toBe('off');
});

it('shows the bot with its project while you talk', () => {
  expect(sharedBotSubject(scope() as never, 'p1', bot).name).toBe('Northwind / Designer');
});
