/**
 * navigation — jump-history stack + findReferences tests.
 */
import { describe, expect, it, vi } from 'vitest';
import { createJumpHistory, findReferences } from '../navigation';
import type { LspProviders } from '@/lib/lsp';

// ---------------------------------------------------------------------------
// JumpHistory
// ---------------------------------------------------------------------------

describe('createJumpHistory', () => {
  it('back() returns null when empty', () => {
    expect(createJumpHistory().back()).toBeNull();
  });

  it('forward() returns null when at the end', () => {
    const h = createJumpHistory();
    h.push({ path: '/a.ts', line: 1, character: 0 });
    expect(h.forward()).toBeNull();
  });

  it('back() returns null when at the start (cursor = 0)', () => {
    const h = createJumpHistory();
    h.push({ path: '/a.ts', line: 1, character: 0 });
    h.push({ path: '/b.ts', line: 2, character: 0 });
    h.back();
    // now at cursor 0 — one more back() should return null
    expect(h.back()).toBeNull();
  });

  it('push discards forward entries after back()', () => {
    const h = createJumpHistory();
    h.push({ path: '/a.ts', line: 1, character: 0 });
    h.push({ path: '/b.ts', line: 2, character: 0 });
    h.back(); // cursor = 0
    // push from the middle → /c.ts replaces /b.ts
    h.push({ path: '/c.ts', line: 3, character: 0 });
    expect(h.size).toBe(2);
    expect(h.forward()).toBeNull(); // nothing ahead
  });

  it('caps at MAX_HISTORY (100) entries', () => {
    const h = createJumpHistory();
    for (let i = 0; i < 110; i++) {
      h.push({ path: `/file${i}.ts`, line: i, character: 0 });
    }
    expect(h.size).toBe(100);
  });

  // --- review #7: both endpoints recorded ---

  it('two sequential jumps then two backs returns intermediate then origin', () => {
    const h = createJumpHistory();
    const a = { path: '/a.ts', line: 0, character: 0 };
    const b = { path: '/b.ts', line: 10, character: 0 };
    const c = { path: '/c.ts', line: 20, character: 0 };
    // First jump: A → B (push A, then B)
    h.push(a);
    h.push(b);
    // Second jump: B → C (push C; B is already last entry so no double-push)
    h.push(c);
    // cursor=2, stack=[A,B,C]
    expect(h.cursor).toBe(2);
    expect(h.size).toBe(3);
    // first back() → B
    expect(h.back()).toEqual(b);
    // second back() → A
    expect(h.back()).toEqual(a);
    // back at origin
    expect(h.back()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// findReferences
// ---------------------------------------------------------------------------

describe('findReferences', () => {
  function makeProviders(refs: ReturnType<LspProviders['getReferences']>): LspProviders {
    return {
      getDefinition: vi.fn().mockResolvedValue([]),
      getReferences: vi.fn().mockReturnValue(refs),
      getHover: vi.fn().mockResolvedValue(null),
      getWorkspaceSymbols: vi.fn().mockResolvedValue([]),
    };
  }

  it('passes includeDeclaration=false by default', async () => {
    const providers = makeProviders(Promise.resolve([]));
    await findReferences(providers, 'proj1', 'typescript', '/src/a.ts', { line: 0, character: 0 });
    expect(providers.getReferences).toHaveBeenCalledWith('proj1', 'typescript', {
      filePath: '/src/a.ts',
      position: { line: 0, character: 0 },
      includeDeclaration: false,
    });
  });

  it('returns [] and logs a warning when providers.getReferences throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const providers = makeProviders(Promise.reject(new Error('oops')));

    const result = await findReferences(providers, 'proj1', 'typescript', '/src/a.ts', {
      line: 0,
      character: 0,
    });

    expect(result).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[navigation]'), expect.any(Error));
    warnSpy.mockRestore();
  });
});
