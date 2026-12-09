import { describe, it, expect } from 'vitest';
import {
  literalDirectiveFormatter,
  mentionDirectiveFormatter,
  shouldCloseTriggerOnInsert,
} from '../directive-formatter';

describe('literalDirectiveFormatter', () => {
  describe('with "@" prefix', () => {
    const fmt = literalDirectiveFormatter('@');

    // `insertDirective` (the engine's own insertion, not the formatter) owns
    // the trailing space via `appendSpace` — serialize() must emit none.
    it('serialize inserts prefix + id with no trailing space', () => {
      const result = fmt.serialize({ id: 'src/a.ts', type: 'file', label: 'a.ts' });
      expect(result).toBe('@src/a.ts');
    });
  });

  describe('with "/" prefix', () => {
    const fmt = literalDirectiveFormatter('/');

    it('serialize inserts prefix + id with no trailing space', () => {
      const result = fmt.serialize({ id: 'my-skill', type: 'skill', label: 'My Skill' });
      expect(result).toBe('/my-skill');
    });
  });
});

// ---------------------------------------------------------------------------
// mentionDirectiveFormatter
// ---------------------------------------------------------------------------

describe('mentionDirectiveFormatter', () => {
  const fmt = mentionDirectiveFormatter();

  describe('serialize', () => {
    it('file item → @<id> with no trailing space', () => {
      expect(fmt.serialize({ id: 'src/foo.ts', type: 'file', label: 'foo.ts' })).toBe('@src/foo.ts');
    });

    it('file path with spaces → quoted @"<id>"', () => {
      expect(fmt.serialize({ id: 'docs/my notes.md', type: 'file', label: 'my notes.md' })).toBe('@"docs/my notes.md"');
    });

    it('directory path with spaces → @"<id>/ with the quote left open for drill-down', () => {
      expect(fmt.serialize({ id: 'My Drive/specs', type: 'directory', label: 'specs' })).toBe('@"My Drive/specs/');
    });

    // A session token carries the reference LABEL, never the chat id: the label
    // is what the sent message's chip displays and what the reference line keys on.
    // The draft spells it bare — `expandSessionMentions` adds `session[…]` at submit.
    it('session item → @<label> when no label resolver is given', () => {
      expect(fmt.serialize({ id: 'chat-1', type: 'session', label: 'Fix the parser' })).toBe('@Fix the parser');
    });
  });

  describe('serialize with a label resolver', () => {
    it('session item uses the resolved label, not the item label', () => {
      const withResolver = mentionDirectiveFormatter(() => 'Foo (2)');
      expect(withResolver.serialize({ id: 'chat-2', type: 'session', label: 'Foo' })).toBe('@Foo (2)');
    });
  });
});

// ---------------------------------------------------------------------------
// shouldCloseTriggerOnInsert
// ---------------------------------------------------------------------------

describe('shouldCloseTriggerOnInsert', () => {
  it('returns true for a file item', () => {
    expect(shouldCloseTriggerOnInsert({ id: 'src/a.ts', type: 'file', label: 'a.ts' })).toBe(true);
  });
});
