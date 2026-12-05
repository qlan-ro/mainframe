import { describe, it, expect } from 'vitest';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { contentToPlainText, formatQuotedMessage, toolResultText } from '../message-text';

describe('contentToPlainText', () => {
  it('returns a single text block verbatim', () => {
    const content: DisplayContent[] = [{ type: 'text', text: 'Hello there' }];

    expect(contentToPlainText(content)).toBe('Hello there');
  });

  it('joins multiple text blocks with a blank line', () => {
    const content: DisplayContent[] = [
      { type: 'text', text: 'First paragraph' },
      { type: 'text', text: 'Second paragraph' },
    ];

    expect(contentToPlainText(content)).toBe('First paragraph\n\nSecond paragraph');
  });

  it('includes error blocks using their message', () => {
    const content: DisplayContent[] = [
      { type: 'text', text: 'Ran the command' },
      { type: 'error', message: 'Command failed with exit code 1' },
    ];

    expect(contentToPlainText(content)).toBe('Ran the command\n\nCommand failed with exit code 1');
  });

  it('drops tool_call blocks — their body has its own copy action', () => {
    const content: DisplayContent[] = [
      { type: 'text', text: 'Running a command' },
      {
        type: 'tool_call',
        id: 'call-1',
        name: 'Bash',
        input: { command: 'ls' },
        category: 'default',
        result: { content: 'file.txt', isError: false },
      },
    ];

    expect(contentToPlainText(content)).toBe('Running a command');
  });

  it('drops whitespace-only text blocks', () => {
    const content: DisplayContent[] = [
      { type: 'text', text: '   ' },
      { type: 'text', text: 'Real content' },
    ];

    expect(contentToPlainText(content)).toBe('Real content');
  });

  it('returns an empty string for an empty content array', () => {
    expect(contentToPlainText([])).toBe('');
  });

  it('returns an empty string when every block is empty or unsupported', () => {
    const content: DisplayContent[] = [
      { type: 'text', text: '' },
      { type: 'thinking', thinking: 'internal reasoning' },
      { type: 'compaction' },
    ];

    expect(contentToPlainText(content)).toBe('');
  });
});

describe('formatQuotedMessage', () => {
  it('returns the body unchanged when the quote is null', () => {
    expect(formatQuotedMessage(null, 'a reply')).toBe('a reply');
  });

  it('returns the body unchanged when the quote is an empty string', () => {
    expect(formatQuotedMessage('', 'a reply')).toBe('a reply');
  });

  it('returns the body unchanged when the quote is whitespace only', () => {
    expect(formatQuotedMessage('   \n  ', 'a reply')).toBe('a reply');
  });

  it('prefixes a single-line quote with "> " followed by a blank line and the body', () => {
    expect(formatQuotedMessage('the original message', 'a reply')).toBe('> the original message\n\na reply');
  });

  it('prefixes every line of a multi-line quote with "> "', () => {
    expect(formatQuotedMessage('line one\nline two\nline three', 'a reply')).toBe(
      '> line one\n> line two\n> line three\n\na reply',
    );
  });

  it('sends a quote-only message when the body is empty', () => {
    expect(formatQuotedMessage('the original message', '')).toBe('> the original message');
  });

  it('sends a quote-only message when the body is whitespace only', () => {
    expect(formatQuotedMessage('the original message', '   ')).toBe('> the original message');
  });

  it('trims leading and trailing whitespace off the quote before quoting it', () => {
    expect(formatQuotedMessage('  the original message  ', 'a reply')).toBe('> the original message\n\na reply');
  });

  it('trims trailing whitespace off the body', () => {
    expect(formatQuotedMessage('the original message', 'a reply  ')).toBe('> the original message\n\na reply');
  });

  // Documents current behavior rather than asserting a spec: outer `.trim()` only
  // strips the ends of the combined string, so leading body whitespace survives
  // once a quote block precedes it — see the report for why this looks unintended.
  it('trims the body on both ends when a quote precedes it', () => {
    expect(formatQuotedMessage('the original message', '  a reply  ')).toBe('> the original message\n\na reply');
  });
});

describe('toolResultText', () => {
  it('returns a bare string result unchanged', () => {
    expect(toolResultText('plain output')).toBe('plain output');
  });

  it('reads the content field off a ToolCallResult object', () => {
    expect(toolResultText({ content: 'structured output', isError: false })).toBe('structured output');
  });

  it('returns an empty string when the result has no content field', () => {
    expect(toolResultText({ isError: false })).toBe('');
  });

  it('returns an empty string for undefined', () => {
    expect(toolResultText(undefined)).toBe('');
  });

  it('returns an empty string when content is not a string', () => {
    expect(toolResultText({ content: 42, isError: false })).toBe('');
  });
});
