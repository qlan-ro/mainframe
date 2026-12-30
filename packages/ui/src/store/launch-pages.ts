/** The pages of launches nobody configured: their port is known once a run prints its address. */
import { create } from 'zustand';
import type { LaunchConfiguration } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useLayoutStore } from './layout';
import type { RunState, RunTab } from './run-pane';

/** Ports by launch scope, then by launch name. */
export const useLaunchPages = create<{ pages: Record<string, Record<string, number>> }>()(() => ({ pages: {} }));

/** Another computer's port only opens through a public tunnel, which nobody asked for. */
const opensHere = () => getActiveDaemon().kind === 'local';

/** In every session's workspace: the tab can belong to one that is not open. */
function changeTab(scopeKey: string, name: string, change: Partial<RunTab>) {
  const isIts = (tab: RunTab) => tab.detected && tab.config === name && tab.scopeKey === scopeKey;
  const changed = (run: RunState | null) => {
    if (!run?.panes.some((pane) => pane.tabs.some(isIts))) return run;
    const panes = run.panes.map((pane) => ({
      ...pane,
      tabs: pane.tabs.map((tab) => (isIts(tab) ? { ...tab, ...change } : tab)),
    }));
    return { ...run, panes };
  };
  useLayoutStore.setState(({ run, sessions }) => ({
    run: changed(run),
    sessions: new Map([...sessions].map(([id, session]) => [id, { ...session, run: changed(session.run) }])),
  }));
}

/** Its console tab becomes the page, with the console below it. */
export function openLaunchPage(scopeKey: string, name: string, port: number) {
  const { pages } = useLaunchPages.getState();
  if (pages[scopeKey]?.[name] === port) return;
  useLaunchPages.setState({ pages: { ...pages, [scopeKey]: { ...pages[scopeKey], [name]: port } } });
  if (opensHere()) changeTab(scopeKey, name, { kind: 'preview', port });
}

/** A new run shows its console until it prints an address of its own. */
export function closeLaunchPage(scopeKey: string, name: string) {
  const { pages } = useLaunchPages.getState();
  const { [name]: _closed, ...others } = pages[scopeKey] ?? {};
  useLaunchPages.setState({ pages: { ...pages, [scopeKey]: others } });
  changeTab(scopeKey, name, { kind: 'console', port: undefined });
}

/** The launch as one with a page, once its port is known. */
export function withPage(config: LaunchConfiguration, port: number | undefined): LaunchConfiguration {
  return port === undefined ? config : { ...config, port, preview: opensHere() };
}
