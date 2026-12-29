import type { KeyboardEvent, ReactNode } from 'react';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { isSessionPanelSectionOpen, useUiPrefs, type SessionPanelSectionKey } from '@/store/ui-prefs';
import { BookmarksSection } from './BookmarksSection';
import { ActivitySection } from './ActivitySection';
import {
  AttachmentsSection,
  MemorySection,
  MentionsSection,
  SessionContextProvider,
  SkillsSection,
} from './ContextSections';
import { LaunchSection } from './LaunchSection';
import { PanelEmpty } from './PanelSection';
import { PlanSection } from './PlanSection';
import { PullRequestsSection } from './PullRequestsSection';
import { TasksSection } from './TasksSection';
import { visibleSections } from './panel-sections';

function Plan() {
  const open = useUiPrefs((s) => isSessionPanelSectionOpen(s.sessionPanelSections, 'plan'));
  const toggle = useUiPrefs((s) => s.toggleSessionPanelSection);
  return <PlanSection open={open} onToggle={() => toggle('plan')} />;
}

function renderSection(key: SessionPanelSectionKey, port: number): ReactNode {
  switch (key) {
    case 'prs':
      return <PullRequestsSection key={key} />;
    case 'plan':
      return <Plan key={key} />;
    case 'activity':
      return <ActivitySection key={key} />;
    case 'bookmarks':
      return <BookmarksSection key={key} />;
    case 'launch':
      return <LaunchSection key={key} port={port} />;
    case 'memory':
      return <MemorySection key={key} />;
    case 'mentions':
      return <MentionsSection key={key} />;
    case 'skills':
      return <SkillsSection key={key} />;
    case 'attachments':
      return <AttachmentsSection key={key} port={port} />;
    case 'tasks':
      return <TasksSection key={key} />;
  }
}

export const PANEL_CONTROLS = 'button:not(:disabled),a[href],summary';
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (
    !['ArrowUp', 'ArrowDown'].includes(event.key) ||
    event.defaultPrevented ||
    !event.currentTarget.contains(event.target as Node)
  )
    return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(PANEL_CONTROLS)].filter(
    (row) => !row.closest('[hidden],[aria-hidden=true]'),
  );
  const i = rows.findIndex((row) => row === document.activeElement);
  if (i < 0) return;
  event.preventDefault();
  rows[i + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
}

/** The Session side of the right column: the session's index, one section after another. */
export function SessionPanel() {
  const port = useDaemonPort();
  // No daemon chat until the first message creates it: a draft has no session to index yet.
  const started = useActiveIdentity().chatId != null;
  const hidden = useUiPrefs((s) => s.sessionPanelHiddenSections);
  const sections = visibleSections(hidden, started);
  return (
    <SessionContextProvider>
      <div
        onKeyDown={moveFocus}
        data-testid="session-panel-sections"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-4"
      >
        {sections.length === 0 ? (
          <PanelEmpty data-testid="session-panel-none">Every section is turned off</PanelEmpty>
        ) : (
          sections.map((key) => renderSection(key, port))
        )}
      </div>
    </SessionContextProvider>
  );
}
