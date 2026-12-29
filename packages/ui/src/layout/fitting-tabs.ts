import { useEffect, useRef, useState } from 'react';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { isLaunchStatusLive } from '@/features/run/derive-launch-control';
import { useArtifactLabels } from '@/features/artifact-library/tab-context';
import { useConversationTitles } from '@/features/workspace-chat/conversation-tab-state';
import type { RunPane, RunTab } from '@/store/run-pane';
import { fileTitle } from './WorkspaceTabMenu';

/** Names up to this long are never cut. */
export const SHORT_NAME = 6;
/** The open tab's share of the row beside others. */
const OPEN_SHARE = 0.64;
const LETTER = 6.3;
const ICON_AND_PADDING = 36;
const BUTTON = 30;
const SMALLEST = 80;
const GAP = 4;
const ADD = 36;
const MORE = 76;

export interface FittingTab {
  id: string;
  title: string;
  live: boolean;
}

/** How far a tab with a long name shrinks: its Stop and the open tab's close button keep their room. */
export const smallestTab = (live: boolean, open: boolean) => SMALLEST + (Number(live) + Number(open)) * BUTTON;

function leastWidth({ title, live }: FittingTab): number {
  const short = ICON_AND_PADDING + title.length * LETTER + (live ? BUTTON : 0);
  return (title.length > SHORT_NAME ? smallestTab(live, false) : short) + GAP;
}

function openWidth({ title, live }: FittingTab, row: number): number {
  return Math.min(row * OPEN_SHARE, ICON_AND_PADDING + title.length * LETTER + BUTTON * (live ? 2 : 1)) + GAP;
}

/** The tabs that stand in a row this wide. The open one always does, in the place of the last that fits. */
export function fittingTabs(tabs: FittingTab[], openId: string, row: number): string[] {
  const width = (tab: FittingTab) => (tab.id === openId ? openWidth(tab, row) : leastWidth(tab));
  const total = tabs.reduce((sum, tab) => sum + width(tab), 0);
  if (total <= row - ADD) return tabs.map((tab) => tab.id);
  const open = tabs.find((tab) => tab.id === openId);
  let left = row - ADD - MORE - (open ? width(open) : 0);
  const shown: string[] = [];
  for (const tab of tabs) {
    if (tab.id !== openId) left -= width(tab);
    if (left < 0) break;
    shown.push(tab.id);
  }
  return open && !shown.includes(openId) ? [...shown, openId] : shown;
}

export function useFittingTabs(pane: RunPane | null, statuses: Record<string, LaunchProcessStatus>) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(Infinity);
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect.width) setWidth(entry.contentRect.width);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [pane?.id]);
  const tabs = pane?.tabs ?? [];
  const labels = useArtifactLabels();
  const titles = useConversationTitles(
    tabs,
    tabs.map((tab) => (tab.artifact && labels.get(tab.artifact)?.title) || fileTitle(tab, tabs)),
  );
  const measured = tabs.map((tab, index) => ({
    id: tab.id,
    title: titles[index]!,
    live: !!tab.config && isLaunchStatusLive(statuses[tab.config]),
  }));
  const ids = fittingTabs(measured, pane?.active ?? '', width);
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  return {
    rowRef,
    shown: ids.map((id) => byId.get(id)).filter((tab): tab is RunTab => !!tab),
    hidden: tabs.filter((tab) => !ids.includes(tab.id)),
    openMax: tabs.length > 1 && Number.isFinite(width) ? `${Math.floor(width * OPEN_SHARE)}px` : '100%',
  };
}
