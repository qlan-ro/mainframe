/**
 * The registry and its conflict guard. The registry is declarative data (no
 * feature is allowed to register a second entry under a chord already taken —
 * AC 9), and `visibleShortcuts` is the one dev-gate the cheat sheet and the
 * dispatcher both read (AC 16).
 */
import { describe, expect, it } from 'vitest';
import type { ShortcutDescriptor } from '../shortcut-types';
import { findChordConflicts } from '../conflicts';
import { SHORTCUTS, shortcutById, visibleShortcuts } from '../registry';

describe('SHORTCUTS — well-formedness', () => {
  it('has no chord conflicts on macOS (AC 9)', () => {
    expect(findChordConflicts(SHORTCUTS, true)).toEqual([]);
  });

  it('has no chord conflicts off macOS (AC 9)', () => {
    expect(findChordConflicts(SHORTCUTS, false)).toEqual([]);
  });

  it('declares every id exactly once', () => {
    const ids = SHORTCUTS.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every entry a non-empty label', () => {
    expect(SHORTCUTS.every((entry) => entry.label.trim().length > 0)).toBe(true);
  });
});

describe('SHORTCUTS — the composer redesign entries', () => {
  it('binds ⌘. to stopping the turn and every sub-agent, ignoring key repeat', () => {
    expect(shortcutById('chat.stop')).toMatchObject({
      chord: { code: 'Period', mod: true },
      label: 'Stop the turn and all sub-agents',
      group: 'Chat',
      ignoreRepeat: true,
    });
  });

  it('binds ⌘; to choosing the project of a new session', () => {
    expect(shortcutById('chat.project-picker')).toMatchObject({
      chord: { code: 'Semicolon', mod: true },
      group: 'Chat',
    });
  });

  it('marks nothing else fixed', () => {
    expect(SHORTCUTS.filter((entry: ShortcutDescriptor) => entry.fixed).map((entry) => entry.id)).toEqual([
      'composer.send-other-way',
      'composer.cycle-permission',
    ]);
  });
});

describe('findChordConflicts — the guard itself', () => {
  it('reports a deliberately duplicated chord as a conflict pair', () => {
    const fixture: ShortcutDescriptor[] = [
      { id: 'fixture.a', chord: { code: 'KeyZ', mod: true }, label: 'A', group: 'App' },
      { id: 'fixture.b', chord: { code: 'KeyZ', mod: true }, label: 'B', group: 'App' },
      { id: 'fixture.c', chord: { code: 'KeyY', mod: true }, label: 'C', group: 'App' },
    ];

    const conflicts = findChordConflicts(fixture, true);

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.slice().sort()).toEqual(['fixture.a', 'fixture.b']);
  });
});

describe('visibleShortcuts — AC 16', () => {
  it('excludes the dev-only entry when dev is false', () => {
    const visible = visibleShortcuts(SHORTCUTS, { dev: false });
    expect(visible.some((entry) => entry.id === 'app.automations')).toBe(false);
  });

  it('includes the dev-only entry when dev is true', () => {
    const visible = visibleShortcuts(SHORTCUTS, { dev: true });
    expect(visible.some((entry) => entry.id === 'app.automations')).toBe(true);
  });
});
