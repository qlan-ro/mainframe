import { expect, it, vi } from 'vitest';
import { restrictNavigation } from './navigation';

it('sets the connection policy and forwards only outside HTTP links', () => {
  const open = window.open;
  const forward = vi.fn();
  try {
    restrictNavigation(new URL('https://daemon.example:31415'), forward);
    expect(document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toBe(
      'connect-src https://daemon.example:31415 wss://daemon.example:31415; frame-src https://daemon.example:31415/api/html-preview-document/',
    );
    expect(window.open('https://docs.example/page')).toBeNull();
    window.open('file:///tmp/fixture');
    window.open('https://daemon.example:31415/page');
    expect(forward.mock.calls).toEqual([['https://docs.example/page']]);
  } finally {
    window.open = open;
  }
});
