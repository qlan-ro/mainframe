import { describe, it, expect, vi } from 'vitest';

vi.mock('../daemon-client', () => ({ daemonClient: {} }));
vi.mock('../daemon-support', () => ({ supportsTranscriptReady: vi.fn() }));
vi.mock('../acp/sessions', () => ({ attachChatSession: vi.fn(), isAcpLinkUp: vi.fn() }));

import { describeLoadError, failureText, isTransientLoadFailure } from '../chat-load';

describe('isTransientLoadFailure', () => {
  it('treats any failure on a down link as a reconnect case', () => {
    expect(isTransientLoadFailure(new Error('replay aborted'), false)).toBe(true);
  });

  it.each(['replay cancelled', 'replay superseded', 'replay disconnected', '[acp] resume connection superseded'])(
    'treats "%s" as superseded by a reconnect or gap',
    (message) => {
      expect(isTransientLoadFailure(new Error(message), true)).toBe(true);
    },
  );

  it.each(['replay aborted', 'replay rejected', 'replay invalid', 'chat not found'])(
    'treats "%s" on a live link as a real failure',
    (message) => {
      expect(isTransientLoadFailure(new Error(message), true)).toBe(false);
    },
  );
});

describe('describeLoadError', () => {
  it('words the known replay outcomes for people', () => {
    expect(describeLoadError(new Error('replay aborted'), true)).toMatch(/stopped sending/);
    expect(describeLoadError(new Error('replay rejected'), true)).toMatch(/refused/);
  });

  it('passes an unknown reason through without the transport prefix', () => {
    expect(describeLoadError(new Error('[acp] chat not found'), true)).toBe('chat not found');
  });

  it('shortens a very long reason and covers an empty one', () => {
    expect(describeLoadError(new Error('x'.repeat(400)), true).length).toBeLessThanOrEqual(160);
    expect(describeLoadError(new Error(''), true)).toMatch(/went wrong/);
  });
});

describe('a failure that is not an Error instance', () => {
  it('reads a JSON-RPC error object by its message, never as [object Object]', () => {
    const reason = describeLoadError({ code: -32002, message: 'session unavailable: Chat c1 not running' }, true);

    expect(reason).toBe('session unavailable: Chat c1 not running');
  });

  it('reads a wrapped error reply', () => {
    expect(describeLoadError({ error: { code: -1, message: 'daemon busy' } }, true)).toBe('daemon busy');
  });

  it('words known replay outcomes from an object the same as from an Error', () => {
    expect(describeLoadError({ code: -32000, message: 'replay aborted' }, true)).toMatch(/stopped sending/);
  });

  it('reads a bare string', () => {
    expect(describeLoadError('chat not found', true)).toBe('chat not found');
  });

  it('classifies an object by its message too', () => {
    expect(isTransientLoadFailure({ code: -32000, message: 'connection closed before opening' }, true)).toBe(true);
    expect(isTransientLoadFailure({ code: -32002, message: 'session unavailable' }, true)).toBe(false);
  });

  it('falls back to the code, then to a generic line, for an object with no message', () => {
    expect(describeLoadError({ code: -32603 }, true)).toBe('The server could not open it (error -32603).');
    expect(describeLoadError({ data: 1 }, true)).toBe('Something went wrong while opening it.');
  });

  it.each([undefined, null, 42, {}, [], Symbol('x'), () => {}])('never prints [object Object] for %s', (value) => {
    const reason = describeLoadError(value, true);
    expect(reason).not.toMatch(/\[object|undefined|null/);
    expect(reason.length).toBeGreaterThan(0);
  });

  it('extracts nothing readable from an unknown value', () => {
    expect(failureText({ message: 7 })).toBe('');
  });
});
