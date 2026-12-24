import { expect, it, vi } from 'vitest';
import { restrictNavigation } from './navigation';

it('sets the connection policy and forwards only outside links and shared artifacts', () => {
  const open = window.open;
  const forward = vi.fn();
  try {
    restrictNavigation(new URL('https://daemon.example:31415'), forward);
    expect(document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toBe(
      'connect-src https://daemon.example:31415 wss://daemon.example:31415; frame-src https://daemon.example:31415/api/html-preview-document/',
    );
    expect(window.open('https://docs.example/page')).toBeNull();
    window.open('file:///tmp/fixture');
    window.open('mainframe://projects/p1/artifacts/a1?version=2');
    window.open('mainframe://invite#secret');
    window.open('https://daemon.example:31415/page');
    expect(forward.mock.calls).toEqual([
      ['https://docs.example/page'],
      ['mainframe://projects/p1/artifacts/a1?version=2'],
    ]);
  } finally {
    window.open = open;
  }
});

it('reaches nothing on a page without a worker, and still forwards its links', () => {
  const open = window.open;
  const forward = vi.fn();
  try {
    restrictNavigation(null, forward);
    expect(document.head.lastElementChild?.getAttribute('content')).toBe("connect-src 'none'; frame-src 'none'");
    window.open('https://docs.example/page');
    expect(forward.mock.calls).toEqual([['https://docs.example/page']]);
  } finally {
    window.open = open;
  }
});
