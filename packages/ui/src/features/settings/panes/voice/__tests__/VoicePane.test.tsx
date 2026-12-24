import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CredentialRequestEnded, DaemonMeta } from '@qlan-ro/mainframe-types';
import { FakeWorker } from '@/features/credentials/__tests__/fake-worker';
import { reloadRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { stopReading } from '@/features/voice/read-aloud';
import { VOICE_DEFAULTS, useVoicePrefs } from '@/features/voice/voice-prefs';
import { voiceEngine } from '@/features/voice/voice-session';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { VoicePane } from '../VoicePane';

const STUDIO: DaemonMeta = { id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' };
const LAN: DaemonMeta = { id: 'lan', kind: 'remote', label: 'Lab', host: '192.168.1.5:31500', scheme: 'http' };
const SSH: DaemonMeta = { id: 'ssh:build', kind: 'remote', label: 'Build server', host: 'me@build' };

const reconnect = vi.hoisted(() => vi.fn());
const paired = vi.hoisted(() => ({ list: [] as unknown[] }));
const approval = vi.hoisted(() => ({
  check: vi.fn<(workerId: string) => Promise<void>>(),
  open: vi.fn<(workerId: string, requestId: string) => Promise<void>>(),
  listeners: new Set<(ended: unknown) => void>(),
}));
vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemon: { port: async () => 4000 },
    app: { getLocalVoiceToken: async () => 'local-token' },
    daemons: { list: async () => paired.list, getToken: async (id: string) => `${id}-token` },
    personalWorkers: { list: async () => [], reconnect },
    credentialApproval: {
      check: approval.check,
      open: approval.open,
      onEnded: async (listener: (ended: unknown) => void) => {
        approval.listeners.add(listener);
        return () => approval.listeners.delete(listener);
      },
    },
  }),
}));

type Sent = { method: string; url: string; auth: string; body?: unknown };
let sent: Sent[];
let keys: Record<string, boolean>;
let studio: FakeWorker;
let answer: (request: Sent) => Response | undefined;

beforeEach(async () => {
  sent = [];
  keys = {};
  answer = () => undefined;
  studio = new FakeWorker();
  approval.check.mockReset().mockResolvedValue();
  approval.open.mockReset().mockResolvedValue();
  reconnect.mockReset();
  useVoicePrefs.setState(VOICE_DEFAULTS);
  setActiveDaemon({ id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:4000', token: null });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const request: Sent = {
      method: init.method ?? 'GET',
      url,
      auth: new Headers(init.headers).get('authorization') ?? '',
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    sent.push(request);
    const special = answer(request);
    if (special) return special;
    const { origin, pathname } = new URL(url);
    if (pathname.startsWith('/api/credentials')) return studio.fetch(url, init);
    if (request.method === 'GET') return Response.json({ success: true, data: { hasKey: keys[origin] ?? false } });
    keys[origin] = false;
    return Response.json({ success: true });
  });
});

afterEach(() => {
  act(stopReading);
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function show(...workers: DaemonMeta[]) {
  paired.list = workers;
  await act(reloadRemoteDaemons);
  render(<VoicePane />);
}
const row = (id: string) => screen.getByTestId(`voice-key-${id}`);
const writes = () => sent.filter(({ method }) => method !== 'GET');

const ended = (outcome: CredentialRequestEnded['outcome']) => {
  if (outcome === 'approved') keys['https://studio.example'] = true;
  const requestId = studio.waiting[0]!.id;
  act(() => approval.listeners.forEach((listener) => listener({ workerId: 'studio', requestId, outcome })));
};

async function askForKey(id: string) {
  await userEvent.click(await screen.findByTestId(`voice-key-${id}-add`));
  await userEvent.click(await screen.findByTestId('voice-key-enter'));
}

it('shows whether each worker has a key, and asks for one on the worker it is for', async () => {
  keys['http://127.0.0.1:4000'] = true;
  await show(STUDIO);
  await waitFor(() => expect(row('local')).toHaveTextContent('Key set'));
  await waitFor(() => expect(row('studio')).toHaveTextContent('No key'));
  await askForKey('studio');
  const dialog = screen.getByRole('dialog', { name: 'Voice key for Studio' });
  await waitFor(() => expect(within(dialog).getByRole('status')).toHaveTextContent('Waiting for you'));
  expect(writes()).toMatchObject([
    {
      method: 'POST',
      url: 'https://studio.example/api/credentials/requests',
      auth: 'Bearer studio-token',
      body: { change: { action: 'create', purpose: 'voice', hosts: ['api.openai.com'] } },
    },
  ]);
  expect(approval.open).toHaveBeenCalledExactlyOnceWith('studio', studio.waiting[0]!.id);
  expect(document.querySelector('input[type="password"]')).toBeNull();
  ended('approved');
  await waitFor(() => expect(row('studio')).toHaveTextContent('Key set'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('notices an approval that came after its dialog was closed', async () => {
  await show(STUDIO);
  await askForKey('studio');
  await screen.findByTestId('voice-key-show-window');
  await userEvent.click(screen.getByTestId('voice-key-close'));
  expect(row('studio')).toHaveTextContent('No key');
  ended('approved');
  await waitFor(() => expect(row('studio')).toHaveTextContent('Key set'));
});

it('says that a declined request saved nothing', async () => {
  await show(STUDIO);
  await askForKey('studio');
  await screen.findByTestId('voice-key-show-window');
  ended('declined');
  expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent('You declined');
  expect(screen.getByTestId('voice-key-enter')).toHaveTextContent('Try again');
});

it('asks before a worker without a keychain saves a key in a file', async () => {
  studio.refuse['POST /api/credentials/requests'] = 'plaintext_not_accepted';
  await show(STUDIO);
  await askForKey('studio');
  expect(await screen.findByTestId('plaintext-consent')).toHaveTextContent('Mainframe has no keychain on Studio');
  studio.refuse = {};
  await userEvent.click(screen.getByRole('button', { name: 'Save in the file' }));
  await screen.findByTestId('voice-key-show-window');
  expect(studio.status.storage).toBe('plaintext');
  expect(studio.waiting).toHaveLength(1);
});

it('removes a key after asking, and ends the conversation that runs on it', async () => {
  keys['http://127.0.0.1:4000'] = true;
  const end = vi.spyOn(voiceEngine, 'end');
  await show();
  await userEvent.click(await screen.findByTestId('voice-key-local-remove'));
  expect(writes()).toEqual([]);
  await userEvent.click(screen.getByTestId('voice-key-remove-dialog-confirm'));
  await waitFor(() => expect(row('local')).toHaveTextContent('No key'));
  expect(end).toHaveBeenCalled();
  expect(writes()).toMatchObject([
    { method: 'DELETE', url: 'http://127.0.0.1:4000/api/voice/key', auth: 'Bearer local-token' },
  ]);
});

it('says whose key the phone uses, and what it does once a key is gone', async () => {
  keys = { 'http://127.0.0.1:4000': true, 'https://studio.example': true };
  await show(STUDIO);
  expect(screen.getByTestId('voice-keys')).toHaveTextContent(
    'Your phone uses the key of the worker its chat runs on, or of another paired worker if that one has none.',
  );
  for (const [id, text] of [
    ['studio', 'A phone connected to Studio then uses the key of another paired worker, if there is one.'],
    ['local', 'A phone that used this key then uses the key of another paired worker, if there is one.'],
  ]) {
    await userEvent.click(await screen.findByTestId(`voice-key-${id}-remove`));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(text!);
    await userEvent.keyboard('{Escape}');
  }
});

it.each<[string, () => Response, string]>([
  [
    'is offline',
    () => {
      throw new TypeError('offline');
    },
    'Studio is offline or unreachable.',
  ],
  ['is too old', () => new Response('', { status: 404 }), 'Update Mainframe on Studio to use voice with it.'],
])('says why a worker that %s can’t be used, and asks again', async (_name, fail, text) => {
  answer = ({ url }) => (url.startsWith('https://studio') ? fail() : undefined);
  await show(STUDIO);
  await waitFor(() => expect(row('studio')).toHaveTextContent(text));
  answer = () => undefined;
  await userEvent.click(screen.getByTestId('voice-key-studio-check'));
  await waitFor(() => expect(row('studio')).toHaveTextContent('No key'));
});

it.each<[string, () => Response, string]>([
  ['no longer trusts this Mac', () => new Response('', { status: 401 }), 'Pair Studio again to use it.'],
  [
    'takes voice only from its own app',
    () => Response.json({ success: false, error: 'No', code: 'voice_access_denied' }, { status: 401 }),
    'Only Mainframe on Studio itself can use its voice key.',
  ],
])('says what to do about a worker that %s, where asking again can’t help', async (_name, refuse, text) => {
  answer = ({ url }) => (url.startsWith('https://studio') ? refuse() : undefined);
  await show(STUDIO);
  await waitFor(() => expect(row('studio')).toHaveTextContent(text));
  expect(screen.queryByTestId('voice-key-studio-check')).toBeNull();
});

it('asks for nothing on a worker with an unencrypted address', async () => {
  approval.check.mockRejectedValue({ code: 'insecure_transport', message: '' });
  await show(LAN);
  await askForKey('lan');
  expect(await screen.findByRole('alert')).toHaveTextContent('Lab is connected without encryption');
  expect(writes()).toEqual([]);
});

it('opens the connection of an idle SSH worker only when asked to', async () => {
  await show(SSH);
  await waitFor(() => expect(row('local')).toHaveTextContent('No key'));
  expect(row('ssh:build')).toHaveTextContent('Not connected');
  expect(sent.every(({ url }) => url.startsWith('http://127.0.0.1:4000'))).toBe(true);
  expect(reconnect).not.toHaveBeenCalled();
  await userEvent.click(screen.getByTestId('voice-key-ssh:build-check'));
  await waitFor(() => expect(row('ssh:build')).toHaveTextContent(/unreachable|again/));
});

it('keeps the defaults a conversation starts with', async () => {
  await show();
  await userEvent.click(screen.getByTestId('voice-default-exact'));
  await userEvent.click(screen.getByTestId('voice-shared-mode-live'));
  expect(useVoicePrefs.getState()).toMatchObject({ mode: 'exact', sharedMode: 'live' });
});

it('lists the person’s own languages first, and plays the chosen voice at the chosen speed', async () => {
  const spoken: { voice?: { name: string }; rate: number }[] = [];
  const voices = [
    { voiceURI: 'anna', name: 'Anna', lang: 'de-DE' },
    { voiceURI: 'ava', name: 'Ava', lang: 'en-US' },
  ];
  const listeners = new Set<() => void>();
  let ready = false;
  const cancel = vi.fn();
  vi.stubGlobal('SpeechSynthesisUtterance', class {});
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => (ready ? voices : []),
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    speak: (one: (typeof spoken)[number]) => spoken.push(one),
    cancel,
  });
  await show();
  ready = true;
  act(() => listeners.forEach((listener) => listener()));
  await userEvent.click(screen.getByTestId('voice-reading-voice'));
  const names = (await screen.findAllByRole('option')).map((option) => option.textContent);
  expect(names).toEqual(['System default', 'Ava', 'Anna']);
  await userEvent.click(screen.getByTestId('voice-reading-voice-anna'));
  await userEvent.click(screen.getByTestId('voice-reading-rate'));
  await userEvent.click(await screen.findByTestId('voice-reading-rate-1.5'));
  await userEvent.click(screen.getByRole('button', { name: 'Listen' }));
  await waitFor(() => expect(spoken).toMatchObject([{ voice: { name: 'Anna' }, rate: 1.5 }]));
  await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
  expect(cancel).toHaveBeenCalled();
});
