import { CloudOff, Eye, FileText, type LucideIcon } from 'lucide-react';
import { OverviewList, OverviewSection } from '../projects/page/OverviewSection';
import { OverviewRow, projectLane } from '../projects/page/OverviewRow';
import { DismissNotice } from './DismissNotice';
import { describeNotice, type NoticeItem } from './notices';
import { useOpenNotice } from './use-open-notice';

const ICONS: Record<NoticeItem['kind'], LucideIcon> = { shared: Eye, published: FileText, ended: CloudOff };

interface Props {
  items: readonly NoticeItem[];
  /** Names each item's project, for a list that spans several. */
  acrossProjects?: boolean;
  title?: string;
  children?: React.ReactNode;
}

/** What teammates did that asks nothing of this person, each until it is opened or dismissed. */
export function NewsSection({ items, children, title: heading = 'News', acrossProjects = false }: Props) {
  const open = useOpenNotice();
  if (!items.length && !children) return null;
  return (
    <OverviewSection title={heading} testId="news">
      {children}
      <OverviewList label={heading} testId="news" items={items}>
        {(item) => {
          const { title, news, project } = describeNotice(item);
          const Icon = ICONS[item.kind];
          const lane = { id: 'news', text: news, className: acrossProjects ? 'w-52' : 'max-w-72' };
          return (
            <OverviewRow
              key={`${item.kind}:${item.id}`}
              testId={`news-${item.kind}-${item.id}`}
              icon={<Icon aria-hidden />}
              title={title}
              lanes={acrossProjects ? [lane, projectLane(project ?? '')] : [lane]}
              onOpen={item.kind === 'ended' ? undefined : () => void open(item)}
              actions={<DismissNotice item={item} name={title} />}
            />
          );
        }}
      </OverviewList>
    </OverviewSection>
  );
}
