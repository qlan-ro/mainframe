import { describe, expect, it } from 'vitest';
import { readScoped, resolvePreviewUrl } from '../resolve-preview-url';

const SCOPE_A = 'proj-a:/worktrees/a';
const SCOPE_B = 'proj-b:/worktrees/b';

describe('resolvePreviewUrl — same-named configs in two scopes', () => {
  const urls = {
    [SCOPE_A]: { web: 'https://a.trycloudflare.com' },
    [SCOPE_B]: { web: 'https://b.trycloudflare.com' },
  };

  it('reads each tab its own scope’s tunnel', () => {
    expect(resolvePreviewUrl(false, 3000, 'web', SCOPE_A, urls, {}).resolvedUrl).toBe('https://a.trycloudflare.com');
    expect(resolvePreviewUrl(false, 3001, 'web', SCOPE_B, urls, {}).resolvedUrl).toBe('https://b.trycloudflare.com');
  });

  it('never borrows another scope’s tunnel when the tab has no scope', () => {
    expect(resolvePreviewUrl(false, 3000, 'web', undefined, urls, {}).resolvedUrl).toBeNull();
  });

  it('keeps a stopped scope from showing the other scope’s URL', () => {
    const onlyB = { [SCOPE_A]: {}, [SCOPE_B]: { web: 'https://b.trycloudflare.com' } };
    expect(resolvePreviewUrl(false, 3000, 'web', SCOPE_A, onlyB, {}).resolvedUrl).toBeNull();
  });

  it('local previews still open localhost', () => {
    expect(resolvePreviewUrl(true, 3000, 'web', SCOPE_A, urls, {}).resolvedUrl).toBe('http://localhost:3000');
  });
});

describe('readScoped', () => {
  it('reads statuses by scope, never across scopes', () => {
    const statuses = { [SCOPE_B]: { web: 'running' } };
    expect(readScoped(statuses, SCOPE_B, 'web')).toBe('running');
    expect(readScoped(statuses, SCOPE_A, 'web')).toBeNull();
    expect(readScoped(statuses, undefined, 'web')).toBeNull();
  });
});
