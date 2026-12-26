import type { RunState } from './run-pane';

/** Marks a tab's request for the keyboard as used, so showing the tab again takes none. */
export function settleComposerAutofocus(run: RunState, tabId: string): RunState {
  const waits = run.panes.some((pane) => pane.tabs.some((tab) => tab.id === tabId && !tab.suppressComposerAutofocus));
  if (!waits) return run;
  const panes = run.panes.map((pane) => ({
    ...pane,
    tabs: pane.tabs.map((tab) => (tab.id === tabId ? { ...tab, suppressComposerAutofocus: true as const } : tab)),
  }));
  return { ...run, panes };
}
