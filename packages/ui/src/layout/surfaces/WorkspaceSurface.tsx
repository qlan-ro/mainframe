/**
 * layout/surfaces/WorkspaceSurface.tsx — everything that is not the conversation:
 * files, terminals, consoles, previews, URL tabs, and every secondary chat or
 * sub-agent (W8, W9), in one pane model.
 * 1 or 2 panes laid out along `run.dir`. The first pane's tabs are in the title
 * bar (W2); a second pane has its own `WorkspaceTabStrip`. A preview-config tab shows the webview (`PreviewInstance`); a
 * process-config tab shows a full-space console (`ConsoleTab`);
 * a terminal tab shows the PTY; a `url` tab shows an arbitrary address in the
 * same webview (`UrlTabInstance`); a file tab shows the editor/diff/viewer
 * (`EditorTabBody`); a chat or agent tab shows a conversation
 * (`ConversationTabBody`). The surface is a drop target for a tab drag
 * (`data-drop-surface="workspace"`).
 */
import { lazy, Suspense } from 'react';
import { isHtmlFile } from '@/lib/files/file-ref';
import { PreviewInstance } from '@/features/preview/PreviewInstance';
import { WorkspaceHtmlTab } from '@/features/url-tab/WorkspaceHtmlTab';
import { UrlTabInstance } from '@/features/url-tab/UrlTabInstance';
import { ConsoleTab } from '@/features/run/ConsoleTab';
import { ConversationTabBody } from '@/features/workspace-chat/ConversationTabBody';
import { SidebarProvider } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { useSandboxStore } from '@/store/sandbox';
import { useLayoutStore } from '@/store/layout';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { isWorkspaceFilesPanelOpen, useWorkspaceFilesPanel } from '@/store/workspace-files-panel';
import { WorkspaceFilesPanel } from '@/features/files/WorkspaceFilesPanel';
import { WorkspaceEmptyState } from '../WorkspaceEmptyState';
import { WorkspaceTabStrip } from '../WorkspaceTabStrip';
import { EditorTabBody } from './EditorTabBody';
import { WorkspaceTabBoundary } from './WorkspaceTabBoundary';
import { useScopedRun } from './use-scoped-run';
import { isConversationTab, type RunPane, type RunTab } from '@/store/run-pane';

interface WorkspacePaneViewProps {
  pane: RunPane;
  primary: boolean;
  visible: boolean;
  scopeKey: string | null;
  projectId?: string;
}

const ArtifactTab = lazy(() => import('@/features/artifact-library/ArtifactTab'));
const TerminalTab = lazy(() => import('@/features/terminal/TerminalTab').then((m) => ({ default: m.TerminalTab })));

interface TabBodyProps {
  tab: RunTab;
  active: boolean;
  visible: boolean;
  scopeKey: string | null;
  projectId?: string;
}

function WorkspaceTabBody({ tab, active, visible, scopeKey, projectId }: TabBodyProps) {
  const tabScope = tab.scopeKey ?? scopeKey;
  if (tab.kind === 'artifact' && tab.artifact)
    return (
      <div className="absolute inset-0" hidden={!active}>
        <Suspense fallback={null}>
          <ArtifactTab target={tab.artifact} tabId={tab.id} />
        </Suspense>
      </div>
    );
  if (tab.kind === 'terminal') {
    return (
      <Suspense fallback={null}>
        <TerminalTab tab={tab} visible={active && visible} />
      </Suspense>
    );
  }
  if (tab.kind === 'preview') {
    return (
      <PreviewInstance
        tabId={tab.id}
        config={tab.config}
        visible={active && visible}
        scopeKey={tabScope ?? undefined}
        projectId={projectId ?? undefined}
        port={tab.port ?? null}
      />
    );
  }
  if (tab.kind === 'html' || (tab.kind === 'code' && tab.path && isHtmlFile(tab.path)))
    return <WorkspaceHtmlTab tab={tab} active={active} visible={active && visible} />;
  if (tab.kind === 'url') {
    // A corrupt persisted tab with no url resolves to the `invalid` body, which
    // still carries a live address bar — never the placeholder below.
    return (
      <UrlTabInstance
        tabId={tab.id}
        url={tab.url ?? ''}
        visible={active && visible}
        scopeKey={tabScope ?? undefined}
        projectId={projectId ?? undefined}
      />
    );
  }
  if (tab.kind === 'console') {
    return (
      <div className="absolute inset-0" style={{ visibility: active ? 'visible' : 'hidden' }}>
        {tabScope && tab.config ? (
          <ConsoleTab
            scopeKey={tabScope}
            processName={tab.config}
            command={tab.command}
            port={tab.port}
            projectId={projectId}
          />
        ) : (
          <div className="grid h-full place-items-center text-xs text-muted-foreground">Starting…</div>
        )}
      </div>
    );
  }
  if (isConversationTab(tab)) return <ConversationTabBody tab={tab} active={active} />;
  if (!active) return null;
  return (
    <div className="absolute inset-0">
      <EditorTabBody tab={tab} />
    </div>
  );
}

/** The one line under the tabs. A tab with buttons draws it below them. */
const TABS_LINE = 'border-t border-(--pane-line)';

function WorkspacePaneView({ pane, primary, visible, scopeKey, projectId }: WorkspacePaneViewProps) {
  const open = pane.tabs.find((tab) => tab.id === pane.active);
  return (
    <div
      tabIndex={-1}
      data-workspace-pane={pane.id}
      data-testid={`workspace-pane-${pane.id}`}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {!primary && <WorkspaceTabStrip pane={pane} />}
      <div className={cn('relative min-h-0 flex-1', open && isConversationTab(open) && TABS_LINE)}>
        {pane.tabs.map((t) => (
          <WorkspaceTabBoundary key={t.id} tab={t} active={t.id === pane.active}>
            <WorkspaceTabBody
              tab={t}
              active={t.id === pane.active}
              visible={visible}
              scopeKey={scopeKey}
              projectId={projectId}
            />
          </WorkspaceTabBoundary>
        ))}
      </div>
    </div>
  );
}

/** `leaving`: the panel is sliding out, so an emptied one shows nothing rather than the empty state (W5). */
export function WorkspaceSurface({ leaving = false, visible = true }: { leaving?: boolean; visible?: boolean } = {}) {
  const { run, scopeKey: activeScopeKey, projectId } = useScopedRun();
  const sessionId = useLayoutStore((s) => s.activeSessionId);
  const processStatuses = useSandboxStore((s) => s.processStatuses);
  const hasContent = run && run.panes.some((p) => p.tabs.length > 0);

  // Fallback scope for any legacy tab that predates per-tab scopeKeys: the first
  // scope with statuses for the active project. Filtered tabs carry their own.
  const scopeKey =
    activeScopeKey ??
    (projectId ? (Object.keys(processStatuses).find((k) => k.startsWith(`${projectId}:`)) ?? null) : null);

  // The docked Files sidebar's open state — scoped to the active-bases-store's
  // scopeKey (not the fallback-widened `scopeKey` above, which is a tab-display
  // convenience), and owned here so the sidebar and the content pane below are
  // flex siblings under one SidebarProvider — the panel never overlaps content.
  const filesScopeKey = useActiveBasesStore((s) => s.scopeKey);
  const filesOpen = useWorkspaceFilesPanel((s) => isWorkspaceFilesPanelOpen(s.openByScope, filesScopeKey));
  const setFilesOpen = useWorkspaceFilesPanel((s) => s.setOpen);

  return (
    <SidebarProvider data-testid="workspace-surface" open={filesOpen} onOpenChange={setFilesOpen} className="h-full">
      <div className={cn('flex h-full min-w-0 flex-1 flex-col', !hasContent && TABS_LINE)}>
        {hasContent ? (
          <div className={`flex min-h-0 flex-1 ${run.dir === 'h' ? 'flex-col' : 'flex-row'}`}>
            {run.panes.map((pane, i) => (
              <div
                key={pane.id}
                className={`flex min-h-0 min-w-0 flex-1 ${
                  i > 0 ? (run.dir === 'h' ? 'border-t border-border' : 'border-l border-border') : ''
                }`}
              >
                <WorkspacePaneView
                  pane={pane}
                  primary={i === 0}
                  visible={visible}
                  scopeKey={scopeKey}
                  projectId={projectId}
                />
              </div>
            ))}
          </div>
        ) : (
          !leaving && <WorkspaceEmptyState key={sessionId} />
        )}
      </div>
      <WorkspaceFilesPanel />
    </SidebarProvider>
  );
}
