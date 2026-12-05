// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { segmentActivityOf } from '../lib/acp/segment-activity';
import { BASE, api, smokeSession, waitFor, answerGate, reconnectAndWake, type SmokeSession } from './acp-smoke-kit';

async function queueWhileGated(smoke: SmokeSession): Promise<void> {
  expect(await smoke.session.prompt('Queued smoke prompt', {})).toEqual({ queued: true });
  await waitFor(() => smoke.sink.messages.some((m) => m.metadata?.queued), 'queued prompt');
  const queued = smoke.sink.messages.find((m) => m.metadata?.queued)!;
  const path = `/api/chats/${smoke.chat.id}/queue/${queued.id}`;
  await api(path, { content: 'Edited smoke prompt' }, 'PATCH');
  const edited = () =>
    smoke.sink.messages.find(
      (message) =>
        message.metadata?.queued &&
        message.content.some((content) => content.type === 'text' && content.text === 'Edited smoke prompt'),
    );
  await waitFor(
    () => edited() !== undefined && !smoke.sink.messages.some((m) => m.id === queued.id),
    'queue replacement',
  );
  const replacement = edited()!;
  expect(replacement.id).not.toBe(queued.id);
  expect(replacement.content).toEqual([{ type: 'text', text: 'Edited smoke prompt' }]);
  expect(smoke.sink.messages.some((m) => m.id === queued.id)).toBe(false);
  await api(`/api/chats/${smoke.chat.id}/queue/${replacement.id}`, undefined, 'DELETE');
  await waitFor(() => !smoke.sink.messages.some((m) => m.id === replacement.id), 'queue cancellation');
}

async function permissions(smoke: SmokeSession): Promise<void> {
  expect(smoke.sink.messages).toEqual([]);
  expect(await smoke.session.prompt('Run `whoami` to check the current user', {})).toEqual({ queued: false });
  await waitFor(() => smoke.sink.gate !== null, 'tool permission');
  expect(smoke.sink.gate!.request.toolName).toBe('Bash');
  expect(smoke.sink.gate!.synthesized).toBe(false);
  await queueWhileGated(smoke);
  answerGate(smoke);
  await waitFor(
    () => smoke.sink.runStates.includes('running') && smoke.sink.runStates.at(-1) === 'idle',
    'turn completion',
  );
  await waitFor(
    () => smoke.sink.messages.flatMap((m) => m.content).some((c) => c.type === 'tool_call' && c.result !== undefined),
    'tool result',
  );
  const user = smoke.sink.messages.find((m) => m.type === 'user');
  expect(user?.id).toEqual(expect.any(String));
  const activity = user?.content[0] && segmentActivityOf(user.content[0]);
  expect(activity).toEqual({
    itemId: expect.any(String),
    key: JSON.stringify([activity?.itemId, 0]),
    origin: 'live',
    streaming: false,
  });
  expect(user?.content).toEqual([{ type: 'text', text: 'Run `whoami` to check the current user', segment: activity }]);
  expect(smoke.sink.messages.some((m) => m.metadata?.queued)).toBe(false);
  await reconnectAndWake(smoke);
}

async function clearContext(smoke: SmokeSession): Promise<void> {
  await smoke.session.prompt('PRE-CLEAR-PROMPT: sketch a greeting helper', {});
  await waitFor(() => smoke.sink.gate !== null, 'plan gate');
  expect(smoke.sink.gate!.request.toolName).toBe('ExitPlanMode');
  await waitFor(() => smoke.sink.messages.length > 0, 'pre-clear transcript');
  const offset = smoke.sink.publications.length;
  answerGate(smoke, true);
  await waitFor(
    () => smoke.sink.publications.slice(offset).some((p) => p.messages.length === 0),
    'atomic transcript clear',
  );
  await waitFor(() => smoke.sink.messages.length > 0 && smoke.sink.runStates.at(-1) === 'idle', 'post-clear turn');
  expect(JSON.stringify(smoke.sink.messages)).not.toContain('PRE-CLEAR-ANSWER');
  await reconnectAndWake(smoke);
}

describe.skipIf(!BASE)('isolated mobile ACP smoke', () => {
  it('preserves permission, queue and replay behavior for the selected recording', async () => {
    const smoke = await smokeSession();
    try {
      const scenario = process.env.ACP_SMOKE_SCENARIO ?? 'permissions';
      if (scenario === 'permissions') await permissions(smoke);
      else if (scenario === 'clear') await clearContext(smoke);
      else throw new Error('ACP_SMOKE_SCENARIO must be permissions or clear');
      expect(smoke.sink.publications.every((publication) => publication.historyLoaded)).toBe(true);
    } finally {
      smoke.close();
    }
  }, 60_000);
});
