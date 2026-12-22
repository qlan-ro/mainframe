// Shared steps for scenarios that run foreground work through prompts.

import { check, expectResult } from '../expect.mjs';
import { states } from './transcript.mjs';

export const TURN_TIMEOUT_MS = 30_000;
export const QUIET_MS = 1500;

export function stateIndex(peer, sessionId, from, state, stopReason) {
  return peer
    .updates(sessionId, from)
    .find(
      (u) => u.sessionUpdate === 'state_update' && u.state === state && (!stopReason || u.stopReason === stopReason),
    )?.index;
}

/** Sends a prompt and waits for its insertion and for foreground work to start. */
export async function startTurn(ctx, peer, sessionId, text, options = {}) {
  const start = peer.mark;
  const prompt = ctx.prompt(peer, sessionId, text, options);
  const result = expectResult(await prompt.response(TURN_TIMEOUT_MS), 'An accepted prompt returns a result');
  check(typeof result.messageId === 'string' && result.messageId, 'The prompt response carries the inserted messageId');
  await ctx.waitUserMessage(peer, sessionId, result.messageId, { from: start });
  await ctx.waitState(peer, sessionId, 'running', { from: start, timeoutMs: TURN_TIMEOUT_MS });
  return { ...prompt, start, messageId: result.messageId, runningIndex: stateIndex(peer, sessionId, start, 'running') };
}

/** Waits for the idle that ends the work begun at `from`, and for the session to stay quiet. */
export async function finishWork(ctx, peer, sessionId, from) {
  for (let round = 0; round < 5; round += 1) {
    const runningAt = lastRunning(peer, sessionId, from);
    const idle = await ctx.waitState(peer, sessionId, 'idle', { from: runningAt, timeoutMs: TURN_TIMEOUT_MS });
    await peer.settle(QUIET_MS);
    if (lastRunning(peer, sessionId, from) === runningAt) return idle;
  }
  throw new Error('foreground work kept restarting');
}

function lastRunning(peer, sessionId, from) {
  const running = states(peer.updates(sessionId, from)).filter((u) => u.state !== 'idle');
  return running.at(-1)?.index ?? from;
}

/** One complete turn from idle: prompt, insertion, running, idle. */
export async function runTurn(ctx, peer, sessionId, text, options) {
  const turn = await startTurn(ctx, peer, sessionId, text, options);
  const idle = await finishWork(ctx, peer, sessionId, turn.start);
  return { ...turn, idle };
}

/** Whether any frame the agent sent contains `needle`, anywhere. */
export function agentEchoed(peer, needle) {
  return peer.incoming().some(({ message }) => JSON.stringify(message).includes(needle));
}
