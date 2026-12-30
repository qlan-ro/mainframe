import type { ReactNode } from 'react';
import { CircleCheck, CloudOff, Eye, FileSearch, FileText, MessageSquare, type LucideIcon } from 'lucide-react';
import { useNow } from '@/lib/use-now';
import { useAutomationNews } from '../automations/data/use-automation-news';
import { OverviewList, OverviewSection } from '../projects/page/OverviewSection';
import { OverviewRow, projectLane } from '../projects/page/OverviewRow';
import { EndedSessions } from '../projects/page/SessionRows';
import { formatCompactTime } from '../sessions/compact-time';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { AutomationNewsList } from './AutomationNewsList';
import { DismissNotice } from './DismissNotice';
import { describeNotice, type NoticeItem } from './notices';
import { useOpenNotice } from './use-open-notice';

const ICONS: Record<NoticeItem['kind'], LucideIcon> = {
  shared: Eye,
  published: FileText,
  done: CircleCheck,
  comment: MessageSquare,
  reviewed: FileSearch,
  ended: CloudOff,
};

interface Props {
  items: readonly NoticeItem[];
}

interface HomeProps extends Props {
  /** The sessions that ended and wait to be opened. */
  ended: readonly SessionItem[];
}

interface ListProps extends Props {
  label: string;
  /** On a project's page every row is marked as new and dated. A list across projects names each project instead. */
  inProject?: boolean;
}

function NewsList({ items, label, inProject = false }: ListProps) {
  const open = useOpenNotice();
  const now = useNow();
  return (
    <OverviewList label={label} testId="news" items={items}>
      {(item) => {
        const { title, news, project } = describeNotice(item);
        const Icon = ICONS[item.kind];
        const at = item.kind === 'ended' ? NaN : Date.parse(item.notice.createdAt);
        const lanes = inProject
          ? [
              { id: 'news', text: news, className: 'max-w-72' },
              { id: 'time', text: Number.isFinite(at) ? formatCompactTime(at, now) : '', className: 'w-10' },
            ]
          : [{ id: 'news', text: news, className: 'w-52' }, projectLane(project ?? '')];
        return (
          <OverviewRow
            key={`${item.kind}:${item.id}`}
            testId={`news-${item.kind}-${item.id}`}
            icon={<Icon aria-hidden />}
            title={title}
            unread={inProject || undefined}
            lanes={lanes}
            onOpen={item.kind === 'ended' ? undefined : () => void open(item)}
            actions={<DismissNotice item={item} name={title} />}
          />
        );
      }}
    </OverviewList>
  );
}

const counted = (n: number, one: string) => (n > 0 ? `${n} ${one}${n === 1 ? '' : 's'}` : undefined);

/** What sessions, automations and teammates did that asks nothing of this person, each until it is opened or dismissed. */
export function HomeActivitySection({ items, ended }: HomeProps) {
  const automations = useAutomationNews((s) => s.news);
  if (!items.length && !automations.length && !ended.length) return null;
  const sessions = counted(ended.length, 'session');
  const detail = [sessions && `${sessions} not opened yet`, counted(automations.length, 'automation')];
  return (
    <OverviewSection title="Activity" testId="news" detail={detail.filter(Boolean).join(' · ') || undefined}>
      <EndedSessions sessions={ended} />
      <AutomationNewsList items={automations} />
      <NewsList label="From teammates" items={items} />
    </OverviewSection>
  );
}

/** One project's news, below what else is new there. */
export function NewForYouSection({ items, children }: Props & { children?: ReactNode }) {
  if (!items.length && !children) return null;
  return (
    <OverviewSection title="New for you" testId="news">
      {children}
      <NewsList label="New for you" items={items} inProject />
    </OverviewSection>
  );
}
