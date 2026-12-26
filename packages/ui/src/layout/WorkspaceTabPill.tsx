/**
 * WorkspaceTabPill — one workspace tab: a type glyph, the title, an optional
 * Stop, and a close (×). The shared title-bar tab shape (`tab-shape`), led
 * by the glyph (W2).
 *
 * The leading glyph identifies the tab TYPE by SHAPE and never changes with the
 * process's running/stopped state (eye = preview webview, globe = url,
 * square-terminal = console/logs process, terminal = shell, code = a file,
 * git-compare = a diff, bot = an agent, speech = a chat). Its INK carries the tab's active state instead — one
 * rule for every kind, rather than a per-kind hue.
 *
 * The selected tab keeps its whole title, and `WorkspaceTabs` keeps it in view. Only
 * when the row itself is narrower does its title fade, so its × stays reachable. The others
 * shrink to 60px (glyph plus a few letters) and show their × over the end of the
 * title on hover or keyboard focus, so it takes no space.
 *
 * A launch-config tab (console/preview — the only tabs carrying `config`) whose
 * process is live shows a red Stop as a SEPARATE control between the title and
 * the close, mirroring the toolbar's Stop (todo #206): it stops the config via
 * the same daemon call, without closing the tab.
 *
 * A chat tab follows its chat: the live title, and a dot while it works or needs
 * you. Closing one keeps the chat.
 *
 * A file tab in `preview` mode renders its title italic (the single replace-me
 * slot); double-clicking the pill promotes it to permanent. A dot on the glyph
 * says it has unsaved edits.
 *
 * data-testid: workspace-tab-<id> / workspace-tab-title-<id> / workspace-tab-stop-<id> / workspace-tab-close-<id> /
 * workspace-tab-unsaved-<id>.
 */
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useArtifactLabels } from '@/features/artifact-library/tab-context';
import { Bot, Lock, Code, Diff, Eye, FileText, Globe, Split, Square, SquareTerminal, Terminal, X } from 'lucide-react';
import { ChatIcon, ChatsIcon } from '@/components/ui/glyphs';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import {
  TAB_CLOSE_ATTR,
  TAB_CLOSE_BUTTON,
  TAB_CLOSE_OVERLAY,
  TAB_KEYS_ATTR,
  TAB_HOVER_STYLE,
  tabShape,
} from './tab-shape';
import { useLayoutStore } from '@/store/layout';
import { isLaunchStatusLive } from '@/features/run/derive-launch-control';
import { requestTerminalFocus } from '@/features/terminal/terminal-focus';
import { parentOfSideChat } from '@/features/side-chat/side-chat-ids';
import { useChatTitle } from '@/features/chat/orchestration/use-session-items';
import { ConversationTabDot, useConversationTitle } from '@/features/workspace-chat/conversation-tab-state';
import { workspaceTabAttr } from '@/features/workspace-chat/tab-focus';
import { UnsavedDot } from './UnsavedDot';
import { isConversationTab, type ChatTabRole, type RunPane, type RunTab } from '@/store/run-pane';

const GLYPHS: Record<Exclude<RunTab['kind'], 'chat'>, typeof Eye> = {
  preview: Eye,
  url: Globe,
  artifact: FileText,
  html: Globe,
  console: SquareTerminal,
  terminal: Terminal,
  code: Code,
  skill: Code,
  diff: Diff,
  viewer: FileText,
  agent: Bot,
};

/** A delegated task is the sub-agent's robot, filled (T1c). */
const CHAT_GLYPHS: Record<ChatTabRole, { glyph: typeof Eye; className?: string }> = {
  fork: { glyph: Split, className: 'rotate-90' },
  side: { glyph: ChatsIcon },
  task: { glyph: Bot, className: 'fill-current/25' },
  session: { glyph: ChatIcon },
};

function tabGlyph(tab: RunTab): { glyph: typeof Eye; className?: string } {
  return tab.kind === 'chat' ? CHAT_GLYPHS[tab.role ?? 'session'] : { glyph: GLYPHS[tab.kind] };
}

interface WorkspaceTabPillProps {
  pane: RunPane;
  tab: RunTab;
  configs: LaunchConfiguration[];
  scopeStatuses: Record<string, LaunchProcessStatus>;
  onStop: (config: LaunchConfiguration) => void;
}

/** Reads the chat's title off the session list, which the other kinds have no need of. */
function ConversationTabPill(props: WorkspaceTabPillProps) {
  const parent = useChatTitle(props.tab.role === 'side' ? (parentOfSideChat(props.tab.chatId ?? '') ?? '') : '');
  return <TabPill {...props} parent={parent} title={useConversationTitle(props.tab)} />;
}

export function WorkspaceTabPill(props: WorkspaceTabPillProps) {
  if (isConversationTab(props.tab)) return <ConversationTabPill {...props} />;
  return <TabPill {...props} title={props.tab.title} />;
}

function TabPill({
  pane,
  tab,
  title,
  configs,
  scopeStatuses,
  onStop,
  parent,
}: WorkspaceTabPillProps & { title: string; parent?: string }) {
  const activateRunTab = useLayoutStore((s) => s.activateRunTab);
  const closeRunTab = useLayoutStore((s) => s.closeRunTab);
  const promoteFileTab = useLayoutStore((s) => s.promoteFileTab);
  const isActive = tab.id === pane.active;

  // The config object is resolved so `onStop` hits the same daemon stop call the
  // toolbar uses; only launch tabs carry a `config`, so terminals keep their glyph.
  const config = tab.config ? configs.find((c) => c.name === tab.config) : undefined;
  const live = config ? isLaunchStatusLive(scopeStatuses[config.name]) : false;
  const { glyph, className: glyphClass } = tabGlyph(tab);
  const label = useArtifactLabels((labels) => tab.artifact && labels.get(tab.artifact));
  const Glyph = label?.privateDraft ? Lock : glyph;

  return (
    <div
      data-testid={`workspace-tab-${tab.id}`}
      title={parent ? `Side chat beside ${parent}` : undefined}
      role="tab"
      {...TAB_KEYS_ATTR}
      {...workspaceTabAttr(tab.id)}
      aria-selected={isActive}
      tabIndex={isActive ? 0 : -1}
      onClick={() => {
        activateRunTab(pane.id, tab.id);
        emitSurfaceIntent({ type: 'activate-surface', surface: 'workspace' });
        if (tab.kind === 'terminal') requestTerminalFocus(tab.id);
      }}
      onDoubleClick={() => promoteFileTab(tab.id)}
      className={tabShape(
        isActive,
        // Keeps a tab scrolled into view clear of the fades at the ends of the row.
        cn(
          'scroll-mx-5 gap-1.5 pl-2.5 group-data-filled/tabs:scroll-mx-0',
          isActive ? 'max-w-full shrink-0 pr-1' : 'max-w-44 shrink pr-2.5',
          !isActive && (live ? 'min-w-21 pr-1' : 'min-w-15'),
        ),
      )}
      style={TAB_HOVER_STYLE}
    >
      <span className="relative inline-flex shrink-0">
        <Glyph className={cn('size-3', isActive ? 'text-foreground' : 'text-muted-foreground', glyphClass)} />
        {tab.kind === 'chat' && <ConversationTabDot tab={tab} />}
        {(tab.kind === 'code' || tab.kind === 'skill') && tab.path && <UnsavedDot tab={tab} path={tab.path} />}
      </span>
      <FadeLabel
        data-testid={`workspace-tab-title-${tab.id}`}
        className={cn(!isActive && 'flex-1', tab.mode === 'preview' && 'italic')}
        tooltipDelay={600}
      >
        {label?.title ?? title}
      </FadeLabel>
      {live && config && (
        <Hint label={`Stop ${title}`}>
          <Button
            data-testid={`workspace-tab-stop-${tab.id}`}
            aria-label={`Stop ${title}`}
            variant="ghost"
            size="icon-xs"
            className="rounded-sm hover:bg-foreground/8"
            onClick={(e) => {
              e.stopPropagation();
              onStop(config);
            }}
          >
            <Square className="text-crit" fill="currentColor" />
          </Button>
        </Hint>
      )}
      <span
        className={cn(
          !isActive && TAB_CLOSE_OVERLAY,
          !isActive && 'opacity-0',
          !isActive && 'group-focus-within/tab:opacity-100 group-hover/tab:opacity-100',
          // Left of the Stop, which stays reachable.
          !isActive && live && 'right-8.5',
        )}
      >
        <Hint label={`Close ${label?.title ?? title}`}>
          <Button
            data-testid={`workspace-tab-close-${tab.id}`}
            {...TAB_CLOSE_ATTR}
            aria-label={`Close ${label?.title ?? title}`}
            tabIndex={-1}
            variant="ghost"
            size="icon-xs"
            className={TAB_CLOSE_BUTTON}
            onClick={(e) => {
              e.stopPropagation();
              closeRunTab(pane.id, tab.id);
            }}
          >
            <X />
          </Button>
        </Hint>
      </span>
    </div>
  );
}
