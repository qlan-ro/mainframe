import { describe, it, expect, vi } from 'vitest';
import { parseCommandMetadata } from '../composer-command';

describe('parseCommandMetadata', () => {
  it('returns undefined when the text has no leading slash', () => {
    const resolveCommand = vi.fn();

    expect(parseCommandMetadata('just a plain message', resolveCommand)).toBeUndefined();
    expect(resolveCommand).not.toHaveBeenCalled();
  });

  it('returns undefined when the slash command is unknown', () => {
    const resolveCommand = vi.fn().mockReturnValue(null);

    expect(parseCommandMetadata('/madeup do something', resolveCommand)).toBeUndefined();
    expect(resolveCommand).toHaveBeenCalledWith('madeup');
  });

  it('returns command metadata with trimmed args for a known command', () => {
    const resolveCommand = vi.fn().mockReturnValue({ name: 'review', source: 'project' });

    expect(parseCommandMetadata('/review  please check this  ', resolveCommand)).toEqual({
      command: { name: 'review', source: 'project', args: 'please check this' },
    });
  });

  it('returns command metadata with no args field for a known command with no args', () => {
    const resolveCommand = vi.fn().mockReturnValue({ name: 'review', source: 'project' });

    expect(parseCommandMetadata('/review', resolveCommand)).toEqual({
      command: { name: 'review', source: 'project', args: undefined },
    });
  });

  it('returns command metadata with no args field when the remainder is whitespace only', () => {
    const resolveCommand = vi.fn().mockReturnValue({ name: 'review', source: 'project' });

    expect(parseCommandMetadata('/review    ', resolveCommand)).toEqual({
      command: { name: 'review', source: 'project', args: undefined },
    });
  });

  it('resolves only the first whitespace-delimited token after the slash', () => {
    const resolveCommand = vi.fn().mockReturnValue({ name: 'review', source: 'project' });

    parseCommandMetadata('/review some args here', resolveCommand);

    expect(resolveCommand).toHaveBeenCalledWith('review');
  });
});
