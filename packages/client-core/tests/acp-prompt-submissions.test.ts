import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InitializeResponse } from '@qlan-ro/mainframe-types';
import { RpcConnection } from '../src/acp-rpc-connection';
import { NO_PROMPT_EXTENSIONS, parsePromptExtensions, startPrompt } from '../src/acp-prompt-client';
import { PromptSubmissions, type PromptOutcome } from '../src/controller/acp-prompt-submissions';
import { NotSentError } from '../src/not-sent-error';
import { FakeSocket } from './fake-socket';
import { runtime } from './runtime';

afterEach(() => vi.useRealTimers());

/** The daemon end of one facade connection at a time; `reconnect()` replaces it like a dropped socket. */
async function daemonLink() {
  vi.useFakeTimers();
  const link = { socket: new FakeSocket(), connection: null as RpcConnection | null };
  const open = async () => {
    const socket = new FakeSocket();
    const connection = new RpcConnection('ws://test', () => socket, runtime);
    const ready = connection.open();
    socket.open();
    await ready;
    Object.assign(link, { socket, connection });
  };
  await open();
  const sender = () => {
    if (!link.connection) throw new NotSentError('not connected');
    return { start: startPrompt.bind(null, link.connection) };
  };
  const prompts = new PromptSubmissions(sender);
  const promptFrames = () =>
    link.socket.sent.filter((frame) => (frame as { method?: string }).method === 'session/prompt') as Array<{
      id: number;
      params: { idempotencyKey: string; prompt: unknown[] };
    }>;
  const drop = () => {
    link.socket.close();
    link.connection = null;
  };
  return { link, prompts, promptFrames, drop, reconnect: open };
}

const request = (text: string, key: string) => ({
  sessionId: 'chat-1',
  prompt: [{ type: 'text' as const, text }],
  idempotencyKey: key,
});

function settledOutcome(outcome: Promise<PromptOutcome>) {
  let value: PromptOutcome | undefined;
  void outcome.then((settled) => (value = settled));
  return () => value;
}

it('waits for insertion past the 30 s request deadline, then reports the inserted message id', async () => {
  const { link, prompts, promptFrames } = await daemonLink();
  const submission = prompts.submit(request('hello', 'key-1'), { resendable: true });
  const outcome = settledOutcome(submission.outcome);

  await vi.advanceTimersByTimeAsync(120_000);
  expect(outcome()).toBeUndefined();
  expect(submission.progress).toBe('waiting');

  const [frame] = promptFrames();
  expect(frame!.params).toEqual(request('hello', 'key-1'));
  link.socket.receive({ jsonrpc: '2.0', id: frame!.id, result: { messageId: 'message:0:top:m1' } });
  await expect(submission.outcome).resolves.toEqual({ kind: 'inserted', messageId: 'message:0:top:m1' });
  expect(prompts.pending).toEqual([]);
});

describe('an error answer says the prompt was not inserted', () => {
  const withdrawn = (reason: string) => ({
    code: -32800,
    message: 'cancelled',
    data: { '_mainframe.dev': { withdrawn: reason } },
  });
  it.each([
    ['withdrawn by Stop', withdrawn('session_cancel'), { kind: 'withdrawn', reason: 'session_cancel' }],
    ['removed in the queue editor', withdrawn('removed'), { kind: 'withdrawn', reason: 'removed' }],
    [
      'withdrawn for a reason a later daemon names',
      withdrawn('superseded'),
      { kind: 'withdrawn', reason: 'superseded' },
    ],
    ['withdrawn by a plain peer', { code: -32800, message: 'cancelled' }, { kind: 'withdrawn', reason: 'unknown' }],
    [
      'refused by the daemon',
      { code: -31001, message: 'refused', data: { '_mainframe.dev': { reason: 'no' } } },
      { kind: 'refused' },
    ],
    [
      'sent to an unknown session',
      { code: -32002, message: 'not found', data: { sessionId: 'chat-1' } },
      { kind: 'refused' },
    ],
  ])('%s', async (_name, error, expected) => {
    const { link, prompts, promptFrames } = await daemonLink();
    const submission = prompts.submit(request('hello', 'key-1'), { resendable: true });
    link.socket.receive({ jsonrpc: '2.0', id: promptFrames()[0]!.id, error });
    await expect(submission.outcome).resolves.toMatchObject({
      ...expected,
      error: expect.objectContaining({ code: error.code }),
    });
  });
});

it('sends a prompt whose connection dropped again after resume, under the same key and a new request', async () => {
  const { link, prompts, promptFrames, drop, reconnect } = await daemonLink();
  const submission = prompts.submit(request('hello', 'key-1'), { resendable: true });
  const outcome = settledOutcome(submission.outcome);
  drop();
  await vi.advanceTimersByTimeAsync(0);
  expect(submission.progress).toBe('reconnecting');

  prompts.resend();
  expect(submission.progress).toBe('reconnecting');

  await reconnect();
  prompts.resend();
  const [retry] = promptFrames();
  expect(retry!.params).toEqual(request('hello', 'key-1'));
  expect(submission.progress).toBe('waiting');
  expect(outcome()).toBeUndefined();

  link.socket.receive({ jsonrpc: '2.0', id: retry!.id, result: { messageId: 'message:0:top:m1' } });
  await expect(submission.outcome).resolves.toEqual({ kind: 'inserted', messageId: 'message:0:top:m1' });
});

it('never sends a command again: a dropped one may or may not be inserted', async () => {
  const { prompts, promptFrames, drop, reconnect } = await daemonLink();
  const submission = prompts.submit(request('/review', 'key-1'), { resendable: false });
  drop();
  await expect(submission.outcome).resolves.toMatchObject({ kind: 'uncertain' });
  await reconnect();
  prompts.resend();
  expect(promptFrames()).toEqual([]);
});

it('refuses a prompt that never left, and writes nothing without a connection', async () => {
  const { link, prompts, drop } = await daemonLink();
  link.connection!.close();
  const unsent = prompts.submit(request('hello', 'key-1'), { resendable: true });
  await expect(unsent.outcome).resolves.toMatchObject({ kind: 'refused', error: expect.any(NotSentError) });

  drop();
  expect(() => prompts.submit(request('hello', 'key-2'), { resendable: true })).toThrow(NotSentError);
  expect(prompts.pending).toEqual([]);
});

it('leaves a dropped prompt uncertain once nothing will resume it', async () => {
  const { prompts, drop } = await daemonLink();
  const submission = prompts.submit(request('hello', 'key-1'), { resendable: true });
  drop();
  await vi.advanceTimersByTimeAsync(0);
  prompts.dispose();
  await expect(submission.outcome).resolves.toMatchObject({ kind: 'uncertain' });
});

describe('what the daemon honors in a prompt', () => {
  const initialized = (capabilities: unknown) => ({ protocolVersion: 2, capabilities }) as InitializeResponse;
  const advertised = { delivery: ['hold', 'steer_only', 'interrupt'], attachmentIds: true, command: true };
  it.each([
    [
      'a Mainframe daemon',
      { session: { prompt: { _meta: { '_mainframe.dev': advertised } } } },
      {
        delivery: ['hold', 'steer_only'],
        attachmentIds: true,
        command: true,
      },
    ],
    ['a plain ACP peer', { session: { prompt: {} } }, NO_PROMPT_EXTENSIONS],
    ['a peer with no session capabilities', undefined, NO_PROMPT_EXTENSIONS],
    [
      'a malformed advertisement',
      { session: { prompt: { _meta: { '_mainframe.dev': { attachmentIds: 'yes' } } } } },
      NO_PROMPT_EXTENSIONS,
    ],
  ])('%s', (_name, capabilities, expected) => {
    expect(parsePromptExtensions(initialized(capabilities))).toEqual(expected);
  });
});
