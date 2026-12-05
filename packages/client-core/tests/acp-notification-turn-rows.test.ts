import { describe, expect, it, vi } from 'vitest';
import { strToU8, zlibSync } from 'fflate';
import type { JsonRpcNotification } from '@qlan-ro/mainframe-types';
import { AcpNotificationRouter } from '../src/acp-notification-router';
import { runtime } from './runtime';

describe('AcpNotificationRouter — _mainframe.dev/turn_rows (todo #467)', () => {
  const RUNNING = { phase: 'running', needsYou: false } as const;
  const item = (id: string) => ({
    sessionUpdate: 'agent_message',
    messageId: id,
    content: [{ type: 'text', text: id }],
    _meta: { '_mainframe.dev': { itemCreated: true } },
  });
  const rows = [
    { turnId: 'turn:a', origin: 'prompt', items: [item('a1'), item('a2')], state: RUNNING, itemsBefore: 3 },
    { turnId: 'turn:a', origin: 'prompt', items: [item('a3')], state: RUNNING, continued: true },
  ];

  function routed(params: unknown) {
    const router = new AcpNotificationRouter(runtime, vi.fn(), vi.fn());
    const calls: unknown[] = [];
    router.onSessionUpdate((sessionId, update) => calls.push([sessionId, 'messageId' in update && update.messageId]));
    router.onTurnRow((sessionId, info) => calls.push([sessionId, info]));
    router.handleNotification({ jsonrpc: '2.0', method: '_mainframe.dev/turn_rows', params } as JsonRpcNotification);
    return calls;
  }

  const expected = [
    ['chat_1', { turnId: 'turn:a', origin: 'prompt', state: RUNNING, itemsBefore: 3 }],
    ['chat_1', 'a1'],
    ['chat_1', 'a2'],
    ['chat_1', { turnId: 'turn:a', origin: 'prompt', state: RUNNING, continued: true }],
    ['chat_1', 'a3'],
  ];

  it('hands each row its info, then its items in order, a continued piece after the row it continues', () => {
    expect(routed({ sessionId: 'chat_1', replace: true, rows })).toEqual(expected);
  });

  it('reads compressed batches of rows the same way', () => {
    const data = btoa(String.fromCharCode(...zlibSync(strToU8(JSON.stringify(rows)))));
    const batch = { sessionId: 'chat_1', encoding: 'deflate+base64', count: 2, data };
    expect(routed({ sessionId: 'chat_1', replace: false, batches: [batch] })).toEqual(expected);
  });

  it('drops a batch for another session whole', () => {
    const data = btoa(String.fromCharCode(...zlibSync(strToU8(JSON.stringify(rows)))));
    const batch = { sessionId: 'chat_2', encoding: 'deflate+base64', count: 2, data };
    expect(routed({ sessionId: 'chat_1', replace: true, batches: [batch] })).toEqual([]);
  });

  describe('a message that cannot be read', () => {
    const SECRET = 'tool-output-secret';
    const secretRows = [{ ...rows[0], items: [{ ...item('a1'), content: [{ type: 'text', text: SECRET }] }] }];
    const deflate = (value: unknown) => btoa(String.fromCharCode(...zlibSync(strToU8(JSON.stringify(value)))));

    function rejected(params: unknown) {
      const router = new AcpNotificationRouter(runtime, vi.fn(), vi.fn());
      const sessions: Array<string | undefined> = [];
      const updates = vi.fn();
      router.onSnapshotRejected((sessionId) => sessions.push(sessionId));
      router.onSessionUpdate(updates);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      router.handleNotification({ jsonrpc: '2.0', method: '_mainframe.dev/turn_rows', params } as JsonRpcNotification);
      const logged = JSON.stringify(warn.mock.calls);
      warn.mockRestore();
      return { sessions, updates, logged };
    }

    it('reports an undecodable batch for its session and applies none of it', () => {
      const batch = { sessionId: 'chat_1', encoding: 'deflate+base64', count: 1, data: btoa('not zlib') };
      const { sessions, updates } = rejected({ sessionId: 'chat_1', replace: false, batches: [batch] });
      expect(sessions).toEqual(['chat_1']);
      expect(updates).not.toHaveBeenCalled();
    });

    it('reports a batch holding a malformed row, logging its index and paths but none of its content', () => {
      const bad = [{ ...secretRows[0], state: { phase: SECRET } }];
      const batch = { sessionId: 'chat_1', encoding: 'deflate+base64', count: 1, data: deflate(bad) };
      const { sessions, updates, logged } = rejected({ sessionId: 'chat_1', replace: false, batches: [batch] });
      expect(sessions).toEqual(['chat_1']);
      expect(updates).not.toHaveBeenCalled();
      expect(logged).toContain('turn row 0 at state.phase');
      expect(logged).not.toContain(SECRET);
    });

    it('reports a batch whose valid rows match its count beside one malformed extra entry', () => {
      const batch = {
        sessionId: 'chat_1',
        encoding: 'deflate+base64',
        count: 2,
        data: deflate([...rows, { turnId: SECRET }]),
      };
      const { sessions, updates, logged } = rejected({ sessionId: 'chat_1', replace: false, batches: [batch] });
      expect(sessions).toEqual(['chat_1']);
      expect(updates).not.toHaveBeenCalled();
      expect(logged).toContain('3 entries, expected 2');
      expect(logged).not.toContain(SECRET);
    });

    it('reports a malformed plain message for the session it names, logging only the paths', () => {
      const bad = [{ ...secretRows[0], origin: SECRET }];
      const { sessions, logged } = rejected({ sessionId: 'chat_1', replace: false, rows: bad });
      expect(sessions).toEqual(['chat_1']);
      expect(logged).toContain('rows.0.origin');
      expect(logged).not.toContain(SECRET);
    });

    it('reports a message that names no session to every session', () => {
      expect(rejected({ replace: false, rows: secretRows }).sessions).toEqual([undefined]);
    });
  });
});
