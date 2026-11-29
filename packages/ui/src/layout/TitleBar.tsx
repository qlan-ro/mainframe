/**
 * TitleBar — the 48px strip across the top of the window, on the shell's
 * `sidebar` ground. It is the ONE window drag region (`data-drag-region`;
 * interactive children are excluded by the host's mousedown handler) and it
 * is in normal flow — nothing `fixed`.
 *
 * It is cut into segments that line up with the columns below (W1), each
 * separator measured from the column edge it stands on (`column-edges`):
 *
 *   [lights + usage capsule] | [session tabs] | [workspace tabs + Files] | [search, Chat, Workspace]
 *
 *   - The first separator stands on the sidebar's right edge. With the sidebar
 *     collapsed there is no edge, so it follows the capsule.
 *   - The second stands on the workspace panel's left edge and the third closes
 *     that segment; both show only while the workspace does.
 *
 * Only the Chats view fills it: in Tasks / Automations / Setup Advisor /
 * Settings the bar keeps just the lights, the capsule, the drag region and
 * (collapsed) the show-sidebar button.
 */
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useSidebar } from '@/components/ui/sidebar';
import { USAGE_CAPSULE_WIDTH, UsageCapsule } from '@/features/quota/UsageCapsule';
import { SessionTabs } from '@/features/session-tabs/SessionTabs';
import { isTauriRuntime } from '@/lib/host/detect';
import { UI_SCALE_FACTORS, useTheme } from '@/store/theme';
import { cn } from '@/lib/utils';
import { useBootRestoring } from '@/features/sessions/runtime/boot-restore';
import { isSurfaceLit, useLayoutStore } from '@/store/layout';
import { useUiPrefs } from '@/store/ui-prefs';
import { useColumnEdges } from './column-edges';
import { TitleBarActions } from './TitleBarActions';
import { TitleBarSeparator } from './TitleBarSeparator';
import { TitleBarWorkspace } from './TitleBarWorkspace';
import { SidebarLeftGlyph } from './surface-icons';

/** The native traffic-light cluster: 3 buttons + gaps + the 20px inset, ≈72–80px. */
const TRAFFIC_LIGHTS_WIDTH = 80;
/** Between the usage capsule and the separator that follows it. */
const CAPSULE_GAP = 12;
function SidebarSegment({ separator, lightsWidth }: { separator: boolean; lightsWidth: number }) {
  const edge = useColumnEdges((s) => s.content);
  const aligned = edge != null;
  return (
    <>
      <div
        data-testid="title-bar-sidebar-segment"
        data-collapsed={aligned ? undefined : ''}
        className="flex h-full shrink-0 items-center"
        style={aligned ? { width: edge } : undefined}
      >
        <div
          aria-hidden
          className="shrink-0"
          style={{ width: aligned ? Math.min(lightsWidth, Math.max(0, edge - 1)) : lightsWidth }}
        />
        <div
          className={cn('flex min-w-0', aligned && 'flex-1 overflow-clip py-1')}
          style={{ paddingRight: aligned ? 0 : CAPSULE_GAP }}
        >
          <UsageCapsule width={aligned ? '100%' : USAGE_CAPSULE_WIDTH} />
        </div>
        {separator ? (
          <TitleBarSeparator testId="title-bar-separator-sidebar" />
        ) : (
          <span aria-hidden className="w-px shrink-0" />
        )}
      </div>
      {edge != null && edge < lightsWidth && (
        <div aria-hidden className="shrink-0" style={{ width: lightsWidth - edge }} />
      )}
    </>
  );
}

/**
 * Everything right of the session tabs. With the workspace beside the chat it
 * starts on the workspace's hairline; with the workspace alone there
 * is no edge to stand on, so it takes the room its tabs need.
 * Children arrive as elements so an edge moving under a drag re-renders this
 * frame and nothing inside it.
 */
function TrailingSegment({
  workspaceLit,
  hidden,
  children,
}: {
  workspaceLit: boolean;
  /** Mounted and laid out, not painted: the boot hold. */
  hidden: boolean;
  children: ReactNode;
}) {
  const edge = useColumnEdges((s) => s.workspace);
  const aligned = workspaceLit && edge != null;
  return (
    <div
      data-testid="title-bar-trailing"
      className={cn(
        'flex h-full items-center pr-3',
        hidden && 'invisible',
        // Over a narrow panel the gaps inside tighten, so the tabs get the room.
        aligned && '@container/trailing',
        aligned || !workspaceLit ? 'shrink-0' : 'max-w-1/2 min-w-0 flex-initial',
      )}
      style={aligned ? { width: `calc(100% - ${edge - 1}px)` } : undefined}
    >
      {children}
    </div>
  );
}

export function TitleBar() {
  const { open, setOpen } = useSidebar();
  const showSidebar = useColumnEdges((s) => !open && s.content == null);
  const uiScale = useTheme((s) => s.uiScale);
  // Native window decorations are measured in logical points, independent of webview zoom.
  const zoom = isTauriRuntime() ? UI_SCALE_FACTORS[uiScale] : 1;
  // Outside Chats the bar is bare window chrome (Codex-style): the tabs, the
  // chat actions belong to the chat surface.
  const chats = useUiPrefs((s) => s.sidebarView) === 'chats';
  const workspaceLit = useLayoutStore((s) => isSurfaceLit(s.layout, 'workspace'));
  // Until the last chat is back the tabs and the chat actions would show a layout built for a draft.
  const restoring = useBootRestoring();

  // With Tao's y inset of 26 pt, the native center is (26 + 14) - (9 + 7) = 24 pt from the top.
  return (
    <div
      data-testid="title-bar"
      data-drag-region
      data-boot-restoring={restoring ? '' : undefined}
      style={{ height: 48 / zoom }}
      className={cn('flex shrink-0 items-center bg-sidebar', restoring && '[&_[data-boot-held]]:invisible')}
    >
      <SidebarSegment separator={chats} lightsWidth={TRAFFIC_LIGHTS_WIDTH / zoom} />

      {/* No padding of its own: it would hold 4px when the columns leave this segment none. */}
      <div data-testid="title-bar-chat-column" className="h-full min-w-0 flex-1 overflow-hidden">
        <div className="flex h-full min-w-0 items-center gap-2 pl-1">
          {showSidebar && (
            <Hint label="Show sidebar">
              <Button
                data-testid="show-sidebar-button"
                aria-label="Show sidebar"
                variant="ghost"
                size="icon-sm"
                onClick={() => setOpen(true)}
                className="text-muted-foreground"
              >
                <SidebarLeftGlyph size={16} />
              </Button>
            </Hint>
          )}
          {chats && (
            <div data-boot-held className="contents">
              <SessionTabs />
            </div>
          )}
        </div>
      </div>

      {chats && (
        <TrailingSegment workspaceLit={workspaceLit} hidden={restoring}>
          {workspaceLit && (
            <>
              <TitleBarSeparator testId="title-bar-separator-workspace" />
              <TitleBarWorkspace />
              <TitleBarSeparator testId="title-bar-separator-actions" className="mx-2 @max-[23rem]/trailing:mx-1" />
            </>
          )}
          <TitleBarActions />
        </TrailingSegment>
      )}
    </div>
  );
}
