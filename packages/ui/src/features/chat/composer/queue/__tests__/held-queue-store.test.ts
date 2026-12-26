// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { CLAIM_MS, useHeldQueue } from '../held-queue-store';

const KEY = 'mf:held-queue';
const at = (second: number) => `2026-11-24T10:00:0${second}.000Z`;
const ref = (messageId: string, second: number, content = messageId, attachmentIds?: string[]): QueuedMessageRef => ({
  messageId,
  chatId: 'chat-1',
  uuid: `u-${messageId}`,
  content,
  timestamp: at(second),
  ...(attachmentIds && { attachmentIds }),
});
const store = () => useHeldQueue.getState();
const ids = (chatId: string) => (store().byChat[chatId] ?? []).map((row) => row.messageId);
const stored = () => JSON.parse(localStorage.getItem(KEY)!).state.byChat;
/** What another window wrote: this one has not heard of it yet. */
const storeElsewhere = (byChat: Record<string, unknown[]>) =>
  localStorage.setItem(KEY, JSON.stringify({ state: { byChat }, version: 1 }));

beforeEach(() => {
  localStorage.clear();
  useHeldQueue.setState({ byChat: {} });
});

describe('held queue store (C10)', () => {
  it('keeps each chat’s rows by time, in storage too, until they are removed', () => {
    store().hold('chat-1', ref('m2', 2, 'second', ['a1']));
    store().hold('chat-1', ref('m1', 1));
    store().hold('chat-1', ref('m1', 1, 'edited elsewhere'));
    store().hold('chat-2', ref('m9', 9));
    const rows = {
      'chat-1': [
        { messageId: 'm1', content: 'edited elsewhere', timestamp: at(1), daemon: 'local' },
        { messageId: 'm2', content: 'second', timestamp: at(2), daemon: 'local', attachmentIds: ['a1'] },
      ],
      'chat-2': [{ messageId: 'm9', content: 'm9', timestamp: at(9), daemon: 'local' }],
    };
    expect(store().byChat).toEqual(rows);
    expect(stored()).toEqual(rows);

    store().clearChat('chat-2');
    store().edit('chat-1', 'm2', 'reworded');
    expect(stored()).toEqual({ 'chat-1': [rows['chat-1'][0], { ...rows['chat-1'][1], content: 'reworded' }] });
    store().remove('chat-1', 'm1');
    expect(ids('chat-1')).toEqual(['m2']);
    store().remove('chat-1', 'm2');
    expect([store().byChat, stored()]).toEqual([{}, {}]);
  });

  it('never writes down what a temporary session holds or sends, and keeps it in memory through other changes', () => {
    store().hold('chat-temp', ref('m1', 1, 'private words'), { temporary: true });
    store().hold('chat-1', ref('m2', 2, 'saved'));
    expect(localStorage.getItem(KEY)).not.toContain('private words');
    store().claimOne('chat-temp', 'm1', 'p1');
    store().startSending('chat-temp', 'm1', 'p1', 'key-m1');

    expect(Object.keys(stored())).toEqual(['chat-1']);
    expect(localStorage.getItem(KEY)).not.toContain('private words');
    expect(ids('chat-temp')).toEqual(['m1']);
  });

  it('starts every change from what another window stored, and follows it as it changes', () => {
    store().hold('chat-1', ref('m1', 1));
    storeElsewhere({ 'chat-2': [{ messageId: 'theirs', content: 'theirs', timestamp: 't' }] });
    // Sent over there: nothing left to claim here.
    expect(store().claimOne('chat-1', 'm1', 'p1')).toEqual([]);
    expect(Object.keys(store().byChat)).toEqual(['chat-2']);

    storeElsewhere({ 'chat-3': [{ messageId: 'x', content: 'theirs', timestamp: 't' }] });
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    expect(Object.keys(store().byChat)).toEqual(['chat-3']);
  });

  it('clears project and legacy rows from fresh storage', () => {
    const row = { messageId: 'm1', content: 'text', timestamp: 't' };
    storeElsewhere({
      tagged: [{ ...row, daemon: 'local', projectId: 'p' }],
      legacy: [row],
      unknown: [row],
      elsewhere: [{ ...row, daemon: 'other', projectId: 'p' }],
      unrelated: [{ ...row, daemon: 'local', projectId: 'other' }],
    });

    store().clearProject('p', ['legacy', 'unrelated']);

    expect(Object.keys(store().byChat)).toEqual(['unknown', 'elsewhere', 'unrelated']);
  });
});

describe('a row being sent', () => {
  const NOW = Date.parse('2026-11-24T10:00:00.000Z');
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    store().hold('chat-1', ref('m1', 1));
    store().hold('chat-1', ref('m2', 2));
  });
  afterEach(() => vi.useRealTimers());

  const claim = (messageId: string, press = 'p1') => store().claimOne('chat-1', messageId, press);
  /** The phone sends every row it shows with one press. */
  const claimBoth = (press = 'p1') => {
    const shown = ids('chat-1').map((messageId) => ({ messageId, content: messageId }));
    return store().claimShown('chat-1', shown, press, new Set());
  };
  const start = (messageId: string, press = 'p1') =>
    store().startSending('chat-1', messageId, press, `key-${messageId}`);
  const claims = () => stored()['chat-1'].map((row: { claim?: { press: string } }) => row.claim?.press);

  it('is claimed once and not edited meanwhile; the others stay free', () => {
    expect(claim('m2').map((row) => row.messageId)).toEqual(['m2']);
    expect([claim('m1'), claim('m2')]).toEqual([[], []]);
    expect(store().edit('chat-1', 'm2', 'changed')).toBe(false);
    start('m2');
    expect(claims()).toEqual([undefined, 'p1']);

    store().releasePress('chat-1', 'p1');
    expect(store().edit('chat-1', 'm2', 'changed')).toBe(true);
    expect(stored()['chat-1'][1].content).toBe('changed');
  });

  it('stays stored while its prompt is out, and a window that quits gives it back unconfirmed, with its key', () => {
    claimBoth();
    start('m1');
    expect(claims()).toEqual(['p1', 'p1']);

    window.dispatchEvent(new Event('pagehide'));
    const plain = (messageId: string, second: number) => ({
      messageId,
      content: messageId,
      timestamp: at(second),
      daemon: 'local',
    });
    expect(stored()['chat-1']).toEqual([
      { ...plain('m1', 1), unconfirmed: true, idempotencyKey: 'key-m1' },
      plain('m2', 2),
    ]);
  });

  it('is lost to a window that leaves it too long, while each one sent renews the rows behind it', () => {
    claimBoth();
    vi.setSystemTime(NOW + CLAIM_MS - 1);
    expect(start('m1')).toBe(true);
    store().remove('chat-1', 'm1');

    vi.setSystemTime(NOW + 2 * CLAIM_MS - 2);
    expect(store().edit('chat-1', 'm2', 'still claimed')).toBe(false);
    vi.setSystemTime(NOW + 2 * CLAIM_MS - 1);
    expect(start('m2')).toBe(false);
  });

  it('goes out once, only for the press that claimed it, and is given back only by that press', () => {
    claimBoth();
    store().releaseUnsent('chat-1');
    claimBoth('p2');

    expect(start('m1')).toBe(false);
    store().releasePress('chat-1', 'p1');
    store().refuse('chat-1', 'm1', 'p1', 'too late');
    expect(claims()).toEqual(['p2', 'p2']);
    expect(stored()['chat-1'][0]).not.toHaveProperty('refused');

    expect([start('m1', 'p2'), start('m1', 'p2'), start('m2')]).toEqual([true, false, false]);
  });
});
