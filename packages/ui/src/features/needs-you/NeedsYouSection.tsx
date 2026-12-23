import {
  ArrowRightLeft,
  BotMessageSquare,
  CircleUserRound,
  CloudOff,
  Eye,
  FileClock,
  FileSearch,
  FileText,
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
import { workerLabel } from '../projects/placement/worker-client';
import { useProjects } from '../sessions/use-projects';
import { describeNeed } from './describe';
import { DismissNotice } from './DismissNotice';
import type { NeedsYouItem } from './needs-you';
import { describeNotice, isNotice, isWaiting } from './notices';
import { useOpenNeed } from './use-open-need';
import { useRunProject } from './use-run-project';

const ICONS: Record<NeedsYouItem['kind'], LucideIcon> = {
  session: MessageCircleMore,
  bot: UsersIcon,
  automation: Zap,
  proposal: BotMessageSquare,
  credential: KeyRound,
  shared: Eye,
  published: FileText,
  ended: CloudOff,
  review: FileSearch,
  offer: ArrowRightLeft,
  taken: ArrowRightLeft,
  device: MonitorSmartphone,
  held: ArrowRightLeft,
  conflict: FileClock,
  assigned: CircleUserRound,
  invitation: Link,
};

interface Props {
  title: string;
  items: readonly NeedsYouItem[];
  /** Names each item's project, for a list that spans several. */
  acrossProjects?: boolean;
}

export function NeedsYouSection({ title, items, acrossProjects = false }: Props) {
  const { projects } = useProjects();
  const run = useRunProject(items);
  const names = { local: (id: string) => projects.find((p) => p.id === id)?.name, run, worker: workerLabel };
  const open = useOpenNeed();
  const waiting = items.filter(isWaiting).length;
  return (
    <OverviewSection
      title={title}
      testId="needs-you"
      detail={
        waiting > 0 && (
          <span className="inline-flex items-center gap-1.5 text-warning">
            <span aria-hidden className="size-1.5 rounded-full bg-warning-dot" />
            {waiting}
          </span>
        )
      }
    >
      {items.length === 0 && <OverviewNote>Nothing needs you right now.</OverviewNote>}
      <OverviewList label={title} testId="needs-you" items={items}>
        {(item) => {
          const { title: text, ask, project } = describeNeed(item, names);
          const Icon = ICONS[item.kind];
          const asked = { id: 'ask', text: ask, className: acrossProjects ? 'w-52' : 'max-w-72' };
          return (
            <OverviewRow
              key={`${item.kind}:${item.id}`}
              testId={`needs-you-${item.kind}-${item.id}`}
              icon={<Icon aria-hidden />}
              title={text}
              lanes={acrossProjects ? [asked, projectLane(project ?? '')] : [asked]}
              onOpen={item.kind === 'ended' ? undefined : () => open(item)}
              actions={isNotice(item) && <DismissNotice item={item} name={describeNotice(item).title} />}
            />
          );
        }}
      </OverviewList>
    </OverviewSection>
  );
}
