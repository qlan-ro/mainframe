import { describe, it, expect } from 'vitest';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import { forkPoints } from '../fork-point';

function msg(id: string, type: DisplayMessage['type'], metadata?: Record<string, unknown>): DisplayMessage {
  return {
    id,
    chatId: 'c1',
    type,
    content: [],
    timestamp: '2026-01-01T00:00:00.000Z',
    ...(metadata ? { metadata } : {}),
  };
}

const DIVIDER = {
  providerSwitch: { segmentId: 'seg_2', kind: 'provider_switch', toAdapterId: 'codex', toAdapterName: 'Codex' },
};
const idle = { isWorking: false };

describe('forkPoints', () => {
  it('forks an assistant turn before the user message that follows it', () => {
    const points = forkPoints(
      [msg('u1', 'user'), msg('a1', 'assistant'), msg('u2', 'user'), msg('a2', 'assistant')],
      idle,
    );

    expect(points.get('a1')).toEqual({ kind: 'before', messageId: 'u2' });
  });

  it('forks the last turn as the whole chat once nothing is running', () => {
    const messages = [msg('u1', 'user'), msg('a1', 'assistant')];

    expect(forkPoints(messages, idle).get('a1')).toEqual({ kind: 'current' });
    expect(forkPoints(messages, { isWorking: true }).has('a1')).toBe(false);
  });

  it('offers the action only on the last assistant message of a run', () => {
    const points = forkPoints(
      [msg('u1', 'user'), msg('a1', 'assistant'), msg('a2', 'assistant'), msg('u2', 'user')],
      idle,
    );

    expect(points.has('a1')).toBe(false);
    expect(points.get('a2')).toEqual({ kind: 'before', messageId: 'u2' });
  });

  it('skips system rows between the turn and the next user message', () => {
    const points = forkPoints(
      [msg('u1', 'user'), msg('a1', 'assistant'), msg('s1', 'system'), msg('u2', 'user')],
      idle,
    );
    expect(points.get('a1')).toEqual({ kind: 'before', messageId: 'u2' });
  });

  it("has nothing to fork before the chat's first user message", () => {
    expect(forkPoints([msg('a0', 'assistant'), msg('u1', 'user')], idle).has('a0')).toBe(false);
  });

  it('does not cut before a message that is still queued or sending', () => {
    expect(
      forkPoints([msg('u1', 'user'), msg('a1', 'assistant'), msg('u2', 'user', { queued: true })], idle).has('a1'),
    ).toBe(false);
    expect(
      forkPoints([msg('u1', 'user'), msg('a1', 'assistant'), msg('u2', 'user', { pending: true })], idle).has('a1'),
    ).toBe(false);
  });

  it('forks only inside the latest provider segment, after its first user message', () => {
    const messages = [
      msg('u1', 'user'),
      msg('a1', 'assistant'),
      msg('d1', 'system', DIVIDER),
      msg('u2', 'user'),
      msg('a2', 'assistant'),
      msg('u3', 'user'),
      msg('a3', 'assistant'),
    ];

    const points = forkPoints(messages, idle);

    expect(points.has('a1')).toBe(false); // before the switch
    expect(points.get('a2')).toEqual({ kind: 'before', messageId: 'u3' });
    expect(points.get('a3')).toEqual({ kind: 'current' });
  });

  describe('with older history not loaded', () => {
    const windowed = { isWorking: false, hasEarlier: true };

    it("offers the turn before the first loaded user message, which is not known to be the chat's first", () => {
      const messages = [
        msg('a0', 'assistant'),
        msg('u1', 'user'),
        msg('a1', 'assistant'),
        msg('u2', 'user'),
        msg('a2', 'assistant'),
      ];

      const points = forkPoints(messages, windowed);

      expect(points.get('a0')).toEqual({ kind: 'before', messageId: 'u1' });
      expect(points.get('a1')).toEqual({ kind: 'before', messageId: 'u2' });
      expect(forkPoints(messages, idle).has('a0')).toBe(false);
    });

    it('still offers forks when the provider-switch divider is above the window', () => {
      const messages = [msg('u1', 'user'), msg('a1', 'assistant'), msg('u2', 'user'), msg('a2', 'assistant')];

      const points = forkPoints(messages, windowed);

      expect(points.get('a1')).toEqual({ kind: 'before', messageId: 'u2' });
      expect(points.get('a2')).toEqual({ kind: 'current' });
    });

    it('keeps the loaded divider rules, so a turn before a loaded switch is still not offered', () => {
      const messages = [
        msg('u1', 'user'),
        msg('a1', 'assistant'),
        msg('d1', 'system', DIVIDER),
        msg('u2', 'user'),
        msg('a2', 'assistant'),
      ];

      expect(forkPoints(messages, windowed).has('a1')).toBe(false);
    });

    it('keeps cutting only at sent messages and never mid-run', () => {
      const messages = [msg('u1', 'user'), msg('a1', 'assistant'), msg('u2', 'user', { queued: true })];

      expect(forkPoints(messages, windowed).has('a1')).toBe(false);
      expect(
        forkPoints([msg('u1', 'user'), msg('a1', 'assistant')], { isWorking: true, hasEarlier: true }).has('a1'),
      ).toBe(false);
    });
  });

  it('refuses a fork cut at the segment opener', () => {
    const messages = [
      msg('u1', 'user'),
      msg('a1', 'assistant'),
      msg('d1', 'system', DIVIDER),
      msg('u2', 'user'),
      msg('a2', 'assistant'),
    ];

    expect(forkPoints(messages, idle).has('a1')).toBe(false);
  });

  describe('turns that did not complete', () => {
    const turn = (id: string, content: DisplayMessage['content']): DisplayMessage => ({
      ...msg(id, 'assistant'),
      content,
    });
    const stopped = [
      { type: 'tool_call', id: 't', name: 'Bash', input: {}, category: 'default', compact: { status: 'cancelled' } },
    ];

    it('does not offer a turn whose call was stopped, whether another message follows or not', () => {
      expect(forkPoints([msg('u1', 'user'), turn('a1', stopped as never), msg('u2', 'user')], idle).has('a1')).toBe(
        false,
      );
      expect(forkPoints([msg('u1', 'user'), turn('a1', stopped as never)], idle).has('a1')).toBe(false);
    });

    it('does not offer a turn that ended in an error row', () => {
      expect(
        forkPoints([msg('u1', 'user'), msg('a1', 'assistant'), msg('e1', 'error'), msg('u2', 'user')], idle).has('a1'),
      ).toBe(false);
    });

    it('does not offer a turn whose prose is still streaming', () => {
      const streaming = [
        { type: 'text', text: 'hal', segment: { itemId: 'i', key: 'k', origin: 'live', streaming: true } },
      ];
      expect(forkPoints([msg('u1', 'user'), turn('a1', streaming as never), msg('u2', 'user')], idle).has('a1')).toBe(
        false,
      );
    });

    it('does not offer a turn the user stopped', () => {
      const stoppedTurn = { ...msg('a1', 'assistant'), metadata: { interrupted: true } };
      expect(forkPoints([msg('u1', 'user'), stoppedTurn, msg('u2', 'user')], idle).has('a1')).toBe(false);
      expect(forkPoints([msg('u1', 'user'), stoppedTurn], idle).has('a1')).toBe(false);
    });
  });
});
