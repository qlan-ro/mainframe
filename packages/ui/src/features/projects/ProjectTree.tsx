/** The sidebar's projects, each with its name parked at the top while its chats scroll under it. */
import { useCallback, useEffect, useMemo, type ComponentPropsWithoutRef } from 'react';
import { useAui } from '@assistant-ui/react';
import { ChevronRight } from 'lucide-react';
import { GroupedVirtuoso, type TopItemListProps } from 'react-virtuoso';
import type { TagColor } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useScrollRegion } from '../shared/SidebarScrollRegion';
import type { SessionGroupResult, SortMode } from '../sessions/view-model/group-sessions';
import { useOpenNewThreadDraft } from '../sessions/new-thread/use-open-new-thread-draft';
import { useStartProjectSession } from '../sessions/new-thread/use-start-new-session';
import { useRowShortcuts } from '../sessions/sidebar/row-order';
import { DraftSessionRow } from '../sessions/DraftSessionRow';
import type { DraftRowState } from '../sessions/sidebar/use-draft-row';
import { useNudgeViewport } from '../sessions/use-nudge-viewport';
import { useProjectRemoval } from '../sessions/use-remove-project';
import { isHere, type SidebarProject } from '../sessions/sidebar/sidebar-projects';
import { takeTurn } from '../sessions/navigation-turn';
import { useOpenProjectHome, useStartElsewhere } from './open-elsewhere';
import { ChatTreeRow } from './ChatTreeRow';
import { ProjectHeader } from './ProjectHeader';
import { chatRows, NO_PROJECT, type ChatRow, type ProjectGroup } from './project-tree';
import { useKeptFocus } from './use-kept-focus';
import { useParkedHeads } from './use-parked-heads';
import { useProjectTree } from './use-project-tree';

interface Props {
  projects: readonly SidebarProject[];
  groups: SessionGroupResult[];
  sort: SortMode;
  /** A session filter is on: every match shows, whatever is folded. */
  filtered: boolean;
  colorOf: (name: string) => TagColor;
  showBots: (projectId: string) => void;
  draft?: DraftRowState;
}

function ParkedHead({ style, children }: TopItemListProps) {
  return <div style={{ ...style, zIndex: 2 }}>{children}</div>;
}
function Head({ style, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div {...props} style={{ ...style, zIndex: 3 }} />;
}
const COMPONENTS = { TopItemList: ParkedHead, Group: Head };

type Line = { group: ProjectGroup; key: string; row?: ChatRow; draft?: boolean; blank?: boolean };

/** An open project without chats still takes one line, for its link. */
function linesOf(group: ProjectGroup): Line[] {
  const lines: Line[] = group.draft ? [{ group, key: 'draft', draft: true }] : [];
  if (group.rows.length > 0) lines.push(...group.rows.map((row) => ({ group, key: row.key, row })));
  else if (!group.folded) lines.push({ group, key: 'empty:' + group.id });
  return lines;
}

/** With only names in it, the list would draw them all anew for its first row, and the keyboard would lose its place. */
function linesOfAll(tree: readonly ProjectGroup[]): Line[][] {
  const lines = tree.map(linesOf);
  const last = tree[tree.length - 1];
  if (last && lines.every((l) => l.length === 0))
    lines[lines.length - 1] = [{ group: last, key: 'blank', blank: true }];
  return lines;
}

function useTreeActions(showBots: Props['showBots']) {
  const { threads } = useAui();
  const openHome = useOpenProjectHome();
  const startElsewhere = useStartElsewhere();
  const startSession = useStartProjectSession();
  const openDraft = useOpenNewThreadDraft();
  const remove = useProjectRemoval();
  const openChat = useCallback(
    (row: ChatRow) => {
      if (row.kind === 'linked') return row.open();
      takeTurn();
      threads.switchToThread(row.item.id);
    },
    [threads],
  );
  return {
    openChat,
    remove,
    showBots,
    openHome: ({ project }: ProjectGroup) => void openHome(project),
    startSession({ id, project }: ProjectGroup) {
      if (project && !isHere(project)) return void startElsewhere(project);
      if (id !== NO_PROJECT) return startSession(id);
      takeTurn();
      void openDraft({ projectId: null }).catch(() => undefined);
    },
  };
}

export function ProjectTree({ projects, groups, sort, filtered, colorOf, showBots, draft }: Props) {
  const parent = useScrollRegion();
  const tree = useProjectTree(projects, groups, sort, filtered, draft?.model ?? undefined);
  const actions = useTreeActions(showBots);
  const rows = useMemo(() => chatRows(tree), [tree]);
  const lines = useMemo(() => linesOfAll(tree), [tree]);
  const flat = useMemo(() => lines.flat(), [lines]);
  const keys = useMemo(
    () => tree.flatMap((group, i) => ['project:' + group.id, ...lines[i]!.map(({ key }) => key)]),
    [tree, lines],
  );
  useNudgeViewport(parent);
  useKeptFocus(parent);
  useRowShortcuts(rows, actions.openChat);
  const park = useParkedHeads(parent);
  useEffect(park, [park, tree]);
  if (!parent) return null;
  return (
    <GroupedVirtuoso
      // Shrunk to the panel by its flex column, it would let a parked name go after one screen.
      className={cn('shrink-0', flat[0]?.blank && '-mb-7')}
      customScrollParent={parent}
      components={COMPONENTS}
      groupCounts={lines.map((l) => l.length)}
      computeItemKey={(index) => keys[index] ?? index}
      increaseViewportBy={200}
      groupContent={(i) => tree[i] && <ProjectHeader group={tree[i]} foldable={!filtered} {...actions} />}
      itemContent={(index) => {
        const line = flat[index];
        if (!line) return null;
        if (line.blank) return <div className="h-7" />;
        return (
          <div className={flat[index + 1]?.group === line.group ? 'px-2' : 'px-2 pb-1'}>
            {line.draft && draft ? (
              <DraftSessionRow projectName={line.group.project?.name} {...draft} />
            ) : line.row ? (
              <ChatTreeRow row={line.row} projectName={line.group.project?.name} colorOf={colorOf} />
            ) : (
              <EmptyProject group={line.group} showBots={showBots} />
            )}
          </div>
        );
      }}
    />
  );
}

function EmptyProject({ group, showBots }: { group: ProjectGroup; showBots: Props['showBots'] }) {
  const { id, project } = group;
  if (project && !isHere(project))
    return <p className="ml-8.5 py-1 text-meta text-muted-foreground">No sessions yet.</p>;
  return (
    <Button
      variant="ghost"
      size="xs"
      className="ml-6.5 gap-0.5 font-normal text-muted-foreground"
      data-testid={`project-view-bots-${id}`}
      onClick={() => showBots(id)}
    >
      View bots
      <ChevronRight />
    </Button>
  );
}
