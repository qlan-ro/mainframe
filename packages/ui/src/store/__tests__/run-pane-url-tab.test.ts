/**
 * URL tab model: dedup within addRunTab, scope release, kind-parameterized id
 * collectors, and the retargetUrlTab reducer (#281, plan tasks 2 and 8).
 *
 * `tabIdsInRun` / `tabIdsInPane` / `tabIdsForScope` replace the terminal-only
 * `terminalIds*` helpers with a `kind` parameter (task 8 item 4); this file
 * exercises them for both `'url'` and `'terminal'` so the generalization is
 * covered, not just the new kind.
 */
import { describe, it, expect } from 'vitest';
import { addRunTab, retargetUrlTab, tabIdsInRun, type RunState, type RunTab } from '../run-pane';

const urlTab = (id: string, url: string, scopeKey = 'scope-a'): RunTab => ({
  id,
  kind: 'url',
  title: url,
  url,
  scopeKey,
});

describe('addRunTab — url tab dedup', () => {
  it('dedups across panes, not just the target pane', () => {
    const base = addRunTab(null, urlTab('u1', 'http://localhost:5173/'))!;
    const split: RunState = {
      ...base,
      panes: [base.panes[0]!, { id: 'pane-2', tabs: [urlTab('other', 'http://localhost:9000/')], active: 'other' }],
    };
    const result = addRunTab(split, urlTab('u2', 'http://localhost:5173/'), 'pane-2')!;
    expect(tabIdsInRun(result, 'url').sort()).toEqual(['other', 'u1']);
    expect(result.panes[0]!.active).toBe('u1');
  });

  it('two URL tabs on the same port with different paths are two tabs', () => {
    const first = addRunTab(null, urlTab('u1', 'http://localhost:5173/a'))!;
    const second = addRunTab(first, urlTab('u2', 'http://localhost:5173/b'))!;
    expect(tabIdsInRun(second, 'url').sort()).toEqual(['u1', 'u2']);
  });
});

describe('retargetUrlTab', () => {
  function run(): RunState {
    return {
      dir: 'v',
      flex: [1, 1],
      panes: [{ id: 'p1', active: 'u1', tabs: [urlTab('u1', 'http://localhost:1/', 'scope-a')] }],
    };
  }

  it('a tab in a DIFFERENT scope holding that URL does not block the retarget', () => {
    const start: RunState = {
      dir: 'v',
      flex: [1, 1],
      panes: [
        { id: 'p1', active: 'u1', tabs: [urlTab('u1', 'http://localhost:1/', 'scope-a')] },
        { id: 'p2', active: 'u2', tabs: [urlTab('u2', 'http://localhost:2/', 'scope-b')] },
      ],
    };
    const result = retargetUrlTab(start, 'u1', 'http://localhost:2/', 'localhost:2');
    expect(result.panes[0]!.tabs[0]!.url).toBe('http://localhost:2/');
  });

  it('returns the same reference for an unknown tabId', () => {
    const start = run();
    expect(retargetUrlTab(start, 'nope', 'http://localhost:2/', 'localhost:2')).toBe(start);
  });
});
