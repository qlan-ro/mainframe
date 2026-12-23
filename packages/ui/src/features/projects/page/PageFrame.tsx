import { useEffect, type ReactNode } from 'react';
import { onUserSent } from '@/features/chat/controller/user-sent';
import { TranscriptCoverProvider } from '@/features/chat/thread/transcript-cover';
import { useViewTabs } from '@/store/view-tabs';
import { usePageTab } from './use-page-tab';

interface Props {
  /** A project id, or `MY_WORK` for Home. */
  pageId: string;
  conversation: string;
  overview: ReactNode;
  children: ReactNode;
}

/** Overview and Chat of one page, over one message box. Sending from Overview shows the answer in Chat. */
export function PageFrame({ pageId, conversation, overview, children }: Props) {
  const { tab } = usePageTab(pageId);
  const show = useViewTabs((s) => s.show);
  useEffect(() => onUserSent(conversation, () => show(pageId, 'chat')), [conversation, pageId, show]);
  return (
    <TranscriptCoverProvider page={overview} shown={tab !== 'chat'}>
      {children}
    </TranscriptCoverProvider>
  );
}
