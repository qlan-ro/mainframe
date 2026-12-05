import { describe, it, expect } from 'vitest';
import { extractMentions, formatFileMention, matchAtTrigger, replaceAtTrigger } from '../mention-token';

describe('formatFileMention', () => {
  it('leaves a plain path unquoted', () => {
    expect(formatFileMention('src/app.ts')).toBe('@src/app.ts');
  });

  it('quotes a path that contains whitespace', () => {
    expect(formatFileMention('my dir/a b.ts')).toBe('@"my dir/a b.ts"');
  });
});

describe('matchAtTrigger', () => {
  it('reads a bare query', () => {
    expect(matchAtTrigger('look at @src/ap')).toBe('src/ap');
    expect(matchAtTrigger('@')).toBe('');
  });

  it('keeps an open quote alive across spaces', () => {
    expect(matchAtTrigger('see @"my dir/a b')).toBe('my dir/a b');
  });

  it('is closed once the quote is closed or the word ended', () => {
    expect(matchAtTrigger('see @"my dir/a b.ts" and')).toBeNull();
    expect(matchAtTrigger('mail a@b')).toBeNull();
    expect(matchAtTrigger('plain text')).toBeNull();
  });
});

describe('replaceAtTrigger', () => {
  it('replaces a bare trigger', () => {
    expect(replaceAtTrigger('look at @src/ap', '@src/app.ts')).toBe('look at @src/app.ts ');
  });

  it('replaces an open quoted trigger including its spaces', () => {
    expect(replaceAtTrigger('see @"my d', '@"my dir/a b.ts"')).toBe('see @"my dir/a b.ts" ');
  });

  it('replaces a leading trigger', () => {
    expect(replaceAtTrigger('@fo', '@foo.ts')).toBe('@foo.ts ');
  });
});

describe('extractMentions', () => {
  it('reads the quoted form with spaces as one file path', () => {
    expect(extractMentions('read @"my dir/a b.ts" please')).toEqual([
      { kind: 'file', name: 'a b.ts', path: 'my dir/a b.ts' },
    ]);
  });

  it('keeps unquoted mentions working', () => {
    expect(extractMentions('@src/app.ts and @reviewer, thanks')).toEqual([
      { kind: 'file', name: 'app.ts', path: 'src/app.ts' },
      { kind: 'agent', name: 'reviewer' },
    ]);
  });

  it('strips trailing punctuation from a bare mention', () => {
    expect(extractMentions('see @src/app.ts, ok')).toEqual([{ kind: 'file', name: 'app.ts', path: 'src/app.ts' }]);
  });

  it('does not treat session references or emails as mentions', () => {
    expect(
      extractMentions('Referenced session @session[Fix login]: /t/a.jsonl\n\nlook at @session[Fix login] a@b.com'),
    ).toEqual([]);
  });
});
