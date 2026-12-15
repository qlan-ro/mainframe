// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { renderMarkdownInto } from '../render-markdown';
import { dismissEarlyBootTranscript, mountEarlyBootTranscript } from '../early-transcript';

afterEach(() => {
  dismissEarlyBootTranscript();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('early-boot transcript', () => {
  it('renders markdown safely without interpreting raw HTML', () => {
    const host = document.createElement('div');
    renderMarkdownInto(
      host,
      [
        '## Heading',
        '',
        'Paragraph with `code` and **bold** and <script>alert(1)</script> and [docs](https://example.com).',
        '',
        '```ts',
        'const x = 1 < 2;',
        '```',
        '',
        '- first item',
        '- second item',
      ].join('\n'),
    );

    expect(host.querySelector('script')).toBeNull();
    expect(host.querySelector('h2')?.textContent).toBe('Heading');
    expect(host.querySelector('strong')?.textContent).toBe('bold');
    expect(host.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
    expect(host.querySelector('pre code')?.textContent).toBe('const x = 1 < 2;');
    expect(host.querySelectorAll('ul li')).toHaveLength(2);
    expect(host.textContent).toContain('<script>alert(1)</script>');
  });

  it('mounts validated messages with accessible log semantics and dismisses cleanly', () => {
    const mounted = mountEarlyBootTranscript({
      chatId: 'chat-1',
      adapterId: 'claude',
      title: 'Test Chat',
      hasMore: true,
      messages: [
        { id: 'm1', role: 'user', blocks: [{ type: 'text', text: 'Hello' }] },
        {
          id: 'm2',
          role: 'assistant',
          blocks: [
            { type: 'tool', title: 'Read file', status: 'completed' },
            { type: 'text', text: 'Done!' },
          ],
        },
      ],
    });
    expect(mounted).toBe(true);
    const overlay = document.querySelector('[data-early-boot-transcript]');
    expect(overlay).not.toBeNull();
    expect(overlay?.querySelector('[role="log"]')?.getAttribute('aria-label')).toBe('Conversation: Test Chat');
    expect(overlay?.querySelectorAll('[data-message-id]')).toHaveLength(2);
    expect(overlay?.textContent).toContain('Read file');
    expect(overlay?.textContent).toContain('Done!');

    dismissEarlyBootTranscript();
    expect(document.querySelector('[data-early-boot-transcript]')).toBeNull();
  });

  it('refuses to mount when messages are empty', () => {
    expect(
      mountEarlyBootTranscript({
        chatId: 'chat-empty',
        adapterId: 'claude',
        hasMore: false,
        messages: [],
      }),
    ).toBe(false);
    expect(document.querySelector('[data-early-boot-transcript]')).toBeNull();
  });
});
