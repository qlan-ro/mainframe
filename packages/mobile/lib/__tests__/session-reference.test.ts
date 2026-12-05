import { describe, it, expect } from 'vitest';
import {
  displayUserText,
  expandSessionMentions,
  nextFreeLabel,
  prependSessionReferences,
  sanitizeReferenceLabel,
} from '../session-reference';

describe('sanitizeReferenceLabel', () => {
  it('keeps letters, digits and the punctuation allowlist', () => {
    expect(sanitizeReferenceLabel('Fix login (v2), please!')).toBe('Fix login (v2), please!');
  });

  it('replaces bracket-hostile characters with spaces and collapses runs', () => {
    expect(sanitizeReferenceLabel('a [b] c/d\ne')).toBe('a b c d e');
  });

  it('falls back for empty titles', () => {
    expect(sanitizeReferenceLabel(null)).toBe('Untitled session');
    expect(sanitizeReferenceLabel('[]')).toBe('Untitled session');
  });
});

describe('nextFreeLabel', () => {
  it('numbers a duplicate', () => {
    expect(nextFreeLabel('Chat', new Set(['Chat', 'Chat (2)']))).toBe('Chat (3)');
    expect(nextFreeLabel('Chat', new Set())).toBe('Chat');
  });
});

describe('expandSessionMentions', () => {
  it('rewrites recorded labels to the wire spelling', () => {
    expect(expandSessionMentions('see @Fix login now', ['Fix login'])).toBe('see @session[Fix login] now');
  });

  it('prefers the longest label', () => {
    expect(expandSessionMentions('@Foo (2) and @Foo', ['Foo', 'Foo (2)'])).toBe('@session[Foo (2)] and @session[Foo]');
  });

  it('leaves unrecorded text and mid-word @ alone', () => {
    expect(expandSessionMentions('mail a@Foo and @Other', ['Foo'])).toBe('mail a@Foo and @Other');
    expect(expandSessionMentions('@Foobar', ['Foo'])).toBe('@Foobar');
  });
});

describe('prependSessionReferences', () => {
  const paths = new Map([['Fix login', '/t/a.jsonl']]);

  it('puts the reference line above the body', () => {
    expect(prependSessionReferences('look at @session[Fix login]', paths)).toBe(
      'Referenced session @session[Fix login]: /t/a.jsonl\n\nlook at @session[Fix login]',
    );
  });

  it('keeps a leading slash command on line 1', () => {
    expect(prependSessionReferences('/review @session[Fix login]', paths)).toBe(
      '/review @session[Fix login]\n\nReferenced session @session[Fix login]: /t/a.jsonl',
    );
  });

  it('adds nothing when no token has a recorded path', () => {
    expect(prependSessionReferences('hello @session[Other]', paths)).toBe('hello @session[Other]');
  });
});

describe('displayUserText', () => {
  it('hides the reference preamble and collapses the token', () => {
    const wire = 'Referenced session @session[Fix login]: /t/a.jsonl\n\nlook at @session[Fix login]';
    expect(displayUserText(wire)).toBe('look at @Fix login');
  });

  it('leaves ordinary text untouched', () => {
    expect(displayUserText('plain')).toBe('plain');
  });

  it('keeps reference-shaped prose that follows a non-blank line', () => {
    const text = 'intro\nReferenced session @session[x]: /p';
    expect(displayUserText(text)).toBe('intro\nReferenced session @x: /p');
  });
});
