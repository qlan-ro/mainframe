import { closeTabChord, fileTitle, WorkspaceTabMenu } from './WorkspaceTabMenu';
import { isFileTab } from '@/store/run-pane-file-tabs';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useArtifactLabels } from '@/features/artifact-library/tab-context';
import { Bot, Lock, Code, Diff, Eye, FileText, Globe, Split, Square, SquareTerminal, Terminal, X } from 'lucide-react';
import { ChatIcon, ChatsIcon } from '@/components/ui/glyphs';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { StateWord } from '@/features/shared/StateWord';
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
import { closeWorkspaceTabs } from '@/store/workspace-tab-actions';
import { isLaunchStatusLive } from '@/features/run/derive-launch-control';
import { requestTerminalFocus } from '@/features/terminal/terminal-focus';
import { parentOfSideChat } from '@/features/side-chat/side-chat-ids';
import { useChatTitle } from '@/features/chat/orchestration/use-session-items';
import { ConversationTabDot, useConversationTitle } from '@/features/workspace-chat/conversation-tab-state';
import { workspaceTabAttr } from '@/features/workspace-chat/tab-focus';
import { TabRename, useIsRenaming } from '@/features/workspace-chat/TabRename';
import { UnsavedDot } from './UnsavedDot';
import { useTabUnsaved } from './use-tab-unsaved';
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
  return (
    <TabPill {...props} tooltip={parent && `Side chat beside ${parent}`} title={useConversationTitle(props.tab)} />
  );
}

function FileTabPill(props: WorkspaceTabPillProps) {
  const { tab, pane } = props;
  const tooltip = useTabUnsaved(tab) ? `${tab.path}, unsaved` : tab.path;
  return <TabPill {...props} title={fileTitle(tab, pane.tabs)} tooltip={tooltip} />;
}

export function WorkspaceTabPill(props: WorkspaceTabPillProps) {
  if (isConversationTab(props.tab)) return <ConversationTabPill {...props} />;
  if (props.tab.path) return <FileTabPill {...props} />;
  return <TabPill {...props} title={fileTitle(props.tab, props.pane.tabs)} />;
}

function TabPill({
  pane,
  tab,
  title: name,
  configs,
  scopeStatuses,
  onStop,
  tooltip,
}: WorkspaceTabPillProps & { title: string; tooltip?: string }) {
  const activateRunTab = useLayoutStore((s) => s.activateRunTab);
  const promoteFileTab = useLayoutStore((s) => s.promoteFileTab);
  const isActive = tab.id === pane.active;

  // The config object is resolved so `onStop` hits the same daemon stop call the
  // toolbar uses; only launch tabs carry a `config`, so terminals keep their glyph.
  const config = tab.config ? configs.find((c) => c.name === tab.config) : undefined;
  const live = config ? isLaunchStatusLive(scopeStatuses[config.name]) : false;
  const { glyph, className: glyphClass } = tabGlyph(tab);
  const label = useArtifactLabels((labels) => tab.artifact && labels.get(tab.artifact));
  const Glyph = label?.privateDraft ? Lock : glyph;
  const renaming = useIsRenaming(tab.id);
  const title = label?.title ?? name;
  const closeChord = closeTabChord(pane, tab);

  return (
    <WorkspaceTabMenu pane={pane} tab={tab}>
      <div
        data-testid={`workspace-tab-${tab.id}`}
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
        className={tabShape(isActive, cn('min-w-0 max-w-48 gap-1.5 pl-2.5 pr-1', !isActive && !live && 'pr-2.5'))}
        style={TAB_HOVER_STYLE}
      >
        {(!isFileTab(tab) || tab.kind === 'diff' || tab.kind === 'html') && (
          <span className="relative inline-flex shrink-0">
            <Glyph className={cn('size-3', isActive ? 'text-foreground' : 'text-muted-foreground', glyphClass)} />
            {tab.kind === 'chat' && <ConversationTabDot tab={tab} />}
          </span>
        )}
        {renaming && tab.chatId ? (
          <TabRename chatId={tab.chatId} title={title} />
        ) : (
          <FadeLabel
            data-testid={`workspace-tab-title-${tab.id}`}
            tooltip={tooltip}
            className={cn(!isActive && 'flex-1', tab.mode === 'preview' && 'italic')}
          >
            {title}
          </FadeLabel>
        )}
        {(tab.kind === 'code' || tab.kind === 'skill') && tab.path && <UnsavedDot tab={tab} />}
        {tab.config && scopeStatuses[tab.config] === 'failed' && <StateWord state="failed" />}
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
          <Hint fixedChord={closeChord} label={`Close ${title}`}>
            <Button
              data-testid={`workspace-tab-close-${tab.id}`}
              {...TAB_CLOSE_ATTR}
              aria-label={`Close ${title}`}
              tabIndex={-1}
              variant="ghost"
              size="icon-xs"
              className={TAB_CLOSE_BUTTON}
              onClick={(e) => {
                e.stopPropagation();
                void closeWorkspaceTabs(pane, [tab]);
              }}
            >
              <X />
            </Button>
          </Hint>
        </span>
      </div>
    </WorkspaceTabMenu>
  );
}
