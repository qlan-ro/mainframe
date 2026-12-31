import { Hint } from '@/components/ui/hint';
import { SidebarEmpty } from '../sessions/filter/SidebarEmpty';
import { useToday } from '@/lib/use-today';
import { useSessionFilters } from '@/store/session-filters';
import { ProjectAvatar } from '../sessions/ProjectAvatar';
import { projectColor } from '../sessions/sidebar/project-color';
import { sessionSections, type Line, type Section } from './session-sections';
/** The sidebar's projects, each with its name parked at the top while its chats scroll under it. */
import { useCallback, useEffect, useMemo, type ComponentPropsWithoutRef } from 'react';
import { useAui } from '@assistant-ui/react';
import { GroupedVirtuoso, type TopItemListProps } from 'react-virtuoso';
import type { TagColor } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { useScrollRegion } from '../shared/SidebarScrollRegion';
import type { SessionGroupResult } from '../sessions/view-model/group-sessions';
import { useOpenNewThreadDraft } from '../sessions/new-thread/use-open-new-thread-draft';
import { useStartProjectSession } from '../sessions/new-thread/use-start-new-session';
import { useRowShortcuts } from '../sessions/sidebar/row-order';
import { useNudgeViewport } from '../sessions/use-nudge-viewport';
import { useProjectRemoval } from '../sessions/use-remove-project';
import { isHere, type SidebarProject } from '../sessions/sidebar/sidebar-projects';
import { takeTurn } from '../sessions/navigation-turn';
import { useOpenProjectHome, useStartElsewhere } from './open-elsewhere';
import { BotFaces } from './BotFaces';
import { ChatTreeRow, ProjectLine } from './ChatTreeRow';
import { PARKED, ProjectHeader } from './ProjectHeader';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { isPinned, type ChatRow, type ProjectGroup } from './project-tree';
import type { SidebarBot } from './sidebar-bots';
import { useKeptFocus } from './use-kept-focus';
import { useParkedHeads } from './use-parked-heads';
import { useProjectTree } from './use-project-tree';

interface Props {
  projects: readonly SidebarProject[];
  groups: SessionGroupResult[];

  /** A session filter is on: every match shows, whatever is folded. */
  filtered: boolean;
  colorOf: (name: string) => TagColor;
  /** The faces, by project. */
  bots: ReadonlyMap<string, readonly SidebarBot[]>;
  newBot: (projectId: string) => void;
}

function ParkedHead({ style, children }: TopItemListProps) {
  return <div style={{ ...style, zIndex: 2 }}>{children}</div>;
}
function Head({ style, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div {...props} style={{ ...style, zIndex: 3 }} />;
}
const COMPONENTS = { TopItemList: ParkedHead, Group: Head };

function useTreeActions(newBot: Props['newBot']) {
  const { threads } = useAui();
  const openHome = useOpenProjectHome();
  const startElsewhere = useStartElsewhere();
  const startSession = useStartProjectSession();
  const openDraft = useOpenNewThreadDraft();
  const remove = useProjectRemoval();
  const openChat = useCallback(
    (row: ChatRow | SidebarBot) => {
      if (row.kind !== 'session') return row.open();
      takeTurn();
      threads.switchToThread(row.item.id);
    },
    [threads],
  );
  return {
    openChat,
    remove,
    newBot,
    openHome: ({ project }: ProjectGroup) => void openHome(project),
    startSession({ id, project }: ProjectGroup) {
      if (project && !isHere(project)) return void startElsewhere(project);
      if (id !== NO_PROJECT) return startSession(id);
      takeTurn();
      void openDraft({ projectId: null }).catch(() => undefined);
    },
  };
}

export function ProjectTree({ projects, groups, filtered, colorOf, bots, newBot }: Props) {
  const parent = useScrollRegion();
  const { tree, hidden, placeOf } = useProjectTree(projects, groups, filtered, bots);
  const actions = useTreeActions(newBot);
  const mode = useSessionFilters((s) => s.groupBy);
  const today = useToday();
  const sections = useMemo(() => sessionSections(tree, mode, today, placeOf), [tree, mode, today, placeOf]);
  const flat = useMemo(() => sections.flatMap((s) => s.lines), [sections]);
  const rows = useMemo(() => flat.flatMap((line) => line.row ?? []), [flat]);
  const keys = useMemo(() => sections.flatMap((s) => ['group:' + s.id, ...s.lines.map((l) => l.key)]), [sections]);
  useNudgeViewport(parent);
  useKeptFocus(parent);
  useRowShortcuts(rows, actions.openChat);
  const park = useParkedHeads(parent);
  useEffect(park, [park, tree]);
  if (!sections.length) return <SidebarEmpty hidden={hidden} filtered={filtered} projectCount={projects.length} />;
  if (!parent) return null;
  return (
    <GroupedVirtuoso
      // Shrunk to the panel by its flex column, it would let a parked name go after one screen.
      className={cn('shrink-0', flat[0]?.blank && '-mb-7')}
      customScrollParent={parent}
      components={COMPONENTS}
      groupCounts={sections.map((s) => s.lines.length)}
      computeItemKey={(index) => keys[index] ?? index}
      increaseViewportBy={200}
      groupContent={(i) => {
        const section = sections[i];
        if (!section) return null;
        return section.project ? (
          <ProjectHeader group={section.project} foldable={!filtered} {...actions} />
        ) : (
          <SectionHeading section={section} />
        );
      }}
      itemContent={(index) => {
        const line = flat[index];
        return (
          line && (
            <TreeLine
              line={line}
              end={mode === 'project' && flat[index + 1]?.group !== line.group}
              mark={mode !== 'project'}
              colorOf={colorOf}
            />
          )
        );
      }}
    />
  );
}

function SectionHeading({ section }: { section: Section }) {
  return (
    <h3
      data-project-head=""
      className={cn(
        'flex items-center gap-1.5 bg-sidebar px-4 pt-3 pb-1 text-meta font-medium text-muted-foreground',
        PARKED,
      )}
    >
      {section.id} <span className="font-normal tabular-nums">{section.lines.length}</span>
    </h3>
  );
}

function TreeLine({ line, end, mark, colorOf }: Pick<Props, 'colorOf'> & { line: Line; end: boolean; mark: boolean }) {
  if (line.blank) return <div className="h-7" />;
  const { row, group, fork } = line;
  const project = group.project;
  if (line.bots)
    return (
      <div className={cn('px-2', end && 'pb-3.5')}>
        <div className="relative pr-1 pb-0.5 pl-8">
          {!group.folded && <ProjectLine />}
          <BotFaces bots={group.bots} label={`Bots of ${project?.name}`} />
        </div>
      </div>
    );
  if (!row) return null;
  return (
    <div className={cn('px-2', end && 'pb-3.5')}>
      <div className={cn('relative', mark && project && isPinned(row) && 'pl-5')}>
        {mark && project && (
          <Hint label={project.name}>
            <span role="img" aria-label={project.name} className="absolute top-1.5 left-2.25 flex">
              <ProjectAvatar size={16} name={project.name} color={projectColor(group.id)} />
            </span>
          </Hint>
        )}
        <ChatTreeRow
          row={row}
          projectName={project?.name}
          colorOf={colorOf}
          alone={mark}
          inOpenProject={!mark && !group.folded}
          fork={fork}
        />
      </div>
    </div>
  );
}
