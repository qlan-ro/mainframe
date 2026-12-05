import { describe, it, expect } from 'vitest';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import { mergePendingSends } from '../pending-sends';
import type { PendingSend } from '../../store/pending-sends';

const PNG = { mediaType: 'image/png', data: 'AAAA' };

function user(id: string, text: string, metadata?: Record<string, unknown>, images: unknown[] = []): DisplayMessage {
  return {
    id,
    chatId: 'c1',
    type: 'user',
    content: [{ type: 'text', text }, ...images] as DisplayMessage['content'],
    timestamp: '2026-01-01T00:00:00.000Z',
    ...(metadata ? { metadata } : {}),
  };
}

function send(id: string, text: string, overrides: Partial<PendingSend> = {}): PendingSend {
  return { id, text, images: [PNG], timestamp: '2026-01-01T00:00:05.000Z', baselineIds: [], ...overrides };
}

describe('mergePendingSends', () => {
  it('returns the transcript untouched when nothing is pending', () => {
    const messages = [user('u1', 'hello')];
    expect(mergePendingSends('c1', messages, [])).toEqual({ messages, settledIds: [] });
  });

  it('shows an unechoed send at once, with its images, after the transcript', () => {
    const { messages, settledIds } = mergePendingSends('c1', [user('u1', 'hello')], [send('p1', 'look at this')]);

    expect(settledIds).toEqual([]);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toEqual({
      id: 'pending:p1',
      chatId: 'c1',
      type: 'user',
      content: [
        { type: 'text', text: 'look at this' },
        { type: 'image', mediaType: 'image/png', data: 'AAAA' },
      ],
      timestamp: '2026-01-01T00:00:05.000Z',
      metadata: { pending: true, sentWhileRunning: false },
    });
  });

  it('omits the text block of an images-only send', () => {
    const { messages } = mergePendingSends('c1', [], [send('p1', '')]);
    expect(messages[0]!.content).toEqual([{ type: 'image', mediaType: 'image/png', data: 'AAAA' }]);
  });

  it('replaces the pending send with the echo, once, and settles it', () => {
    const echo = user('u2', 'look at this', undefined, [{ type: 'image', mediaType: 'image/png', data: 'AAAA' }]);

    const { messages, settledIds } = mergePendingSends(
      'c1',
      [user('u1', 'hello'), echo],
      [send('p1', 'look at this', { baselineIds: ['u1'] })],
    );

    expect(messages.map((m) => m.id)).toEqual(['u1', 'u2']);
    expect(settledIds).toEqual(['p1']);
  });

  it('never mistakes an earlier identical message for the echo', () => {
    const { messages, settledIds } = mergePendingSends(
      'c1',
      [user('u1', 'ok')],
      [send('p1', 'ok', { baselineIds: ['u1'] })],
    );

    expect(messages.map((m) => m.id)).toEqual(['u1', 'pending:p1']);
    expect(settledIds).toEqual([]);
  });

  it('matches repeated identical sends to their echoes one-to-one', () => {
    const pending = [send('p1', 'ok', { images: [] }), send('p2', 'ok', { images: [] })];

    const { messages, settledIds } = mergePendingSends('c1', [user('u1', 'ok')], pending);

    expect(messages.map((m) => m.id)).toEqual(['u1', 'pending:p2']);
    expect(settledIds).toEqual(['p1']);
  });

  it('lends its images to a queued echo and keeps waiting for the dequeued turn', () => {
    const queued = user('q1', 'next thing', { queued: true });

    const { messages, settledIds } = mergePendingSends('c1', [queued], [send('p1', 'next thing')]);

    expect(settledIds).toEqual([]);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.content).toEqual([
      { type: 'text', text: 'next thing' },
      { type: 'image', mediaType: 'image/png', data: 'AAAA' },
    ]);
  });
});
