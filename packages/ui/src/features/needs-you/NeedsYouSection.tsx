import {
  ArrowRightLeft,
  BotMessageSquare,
  CircleUserRound,
  CloudOff,
  FileClock,
  FileSearch,
  KeyRound,
  Link,
  MessageCircleMore,
  MonitorSmartphone,
  Zap,
  UsersIcon,
  type LucideIcon,
} from 'lucide-react';
import { OverviewList, OverviewNote, OverviewSection } from '../projects/page/OverviewSection';
import { OverviewRow, projectLane } from '../projects/page/OverviewRow';
import { cn } from '@/lib/utils';
import { workerLabel } from '../projects/placement/worker-client';
import { useProjects } from '../sessions/use-projects';
import { describeNeed } from './describe';
import type { NeedsYouItem } from './needs-you';
import { askLine } from './request-text';
import { useOpenNeed } from './use-open-need';
import { useRunProject } from './use-run-project';

const ICONS: Record<NeedsYouItem['kind'], LucideIcon> = {
  session: MessageCircleMore,
  bot: UsersIcon,
  automation: Zap,
  agent: Zap,
  proposal: BotMessageSquare,
  credential: KeyRound,
  review: FileSearch,
  offer: ArrowRightLeft,
  taken: ArrowRightLeft,
  device: MonitorSmartphone,
  held: ArrowRightLeft,
  conflict: FileClock,
  assigned: CircleUserRound,
  invitation: Link,
};

const TITLE = 'Needs you';

interface Props {
  items: readonly NeedsYouItem[];
  /** Names each item's project, for a list that spans several. */
  acrossProjects?: boolean;
  /** The conversation next to the list asks something itself. */
  asksBeside?: boolean;
}

export function NeedsYouSection({ items, acrossProjects = false, asksBeside = false }: Props) {
  const { projects } = useProjects();
  const run = useRunProject(items);
  const names = { local: (id: string) => projects.find((p) => p.id === id)?.name, run, worker: workerLabel };
  const open = useOpenNeed();
  const offline = (item: NeedsYouItem) => item.kind === 'session' && item.elsewhere?.offline;
  const away = items.filter(offline).length;
  const here = items.length - away;
  return (
    <OverviewSection
      title={TITLE}
      testId="needs-you"
      waiting={items.length > 0}
      detail={
        items.length > 0 && (
          <>
            {here > 0 && (
              <span className="inline-flex items-center gap-1.5 text-warning">
                <span aria-hidden className="size-1.5 rounded-full bg-warning-dot" />
                {here}
              </span>
            )}
            {away > 0 && <span className="text-muted-foreground"> {away} offline</span>}
          </>
        )
      }
    >
      {items.length === 0 && <OverviewNote>Nothing {asksBeside && 'else '}needs you right now.</OverviewNote>}
      <OverviewList label={TITLE} testId="needs-you" items={items}>
        {(item) => {
          return (
            <NeedRow key={item.kind + item.id} item={item} names={names} open={open} acrossProjects={acrossProjects} />
          );
        }}
      </OverviewList>
    </OverviewSection>
  );
}

function NeedRow({
  item,
  names,
  open,
  acrossProjects,
}: {
  item: NeedsYouItem;
  names: Parameters<typeof describeNeed>[1];
  open: (item: NeedsYouItem) => void;
  acrossProjects: boolean;
}) {
  const offline = (i: NeedsYouItem) => i.kind === 'session' && i.elsewhere?.offline;
  const { title: text, ask, project } = describeNeed(item, names);
  const Icon = offline(item) ? CloudOff : ICONS[item.kind];
  const asWritten =
    (item.kind === 'agent' ? item.reason : item.kind === 'session' && item.session.custom.waitingReason) ===
    'permission';
  const asked = {
    id: 'ask',
    ...askLine(ask, asWritten),
    className: cn(acrossProjects ? 'w-60' : 'max-w-72', asWritten && 'stored-order'),
  };
  return (
    <OverviewRow
      key={`${item.kind}:${item.id}`}
      testId={`needs-you-${item.kind}-${item.id}`}
      icon={<Icon aria-hidden />}
      title={text}
      titleClassName={offline(item) ? 'text-muted-foreground' : undefined}
      lanes={acrossProjects ? [asked, projectLane(project ?? '')] : [asked]}
      stacked={acrossProjects}
      onOpen={() => open(item)}
    />
  );
}
