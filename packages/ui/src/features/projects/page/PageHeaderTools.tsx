import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { useNotesOwner } from '../../cloud/account';
import { MemoryEditor } from '../../my-work/MemoryEditor';
import { useActiveIdentity } from '../../sessions/use-active-identity';
import { useDirectBot } from '../bot-directory';
import { PageTabs } from './PageTabs';

/** The end of the header on Home and on a project's page: Home's memory, then Overview and Chat. */
export function PageHeaderTools() {
  const { chatId, projectId, noProject } = useActiveIdentity();
  const bot = useDirectBot(chatId);
  const accountId = useNotesOwner();
  const pageId = noProject ? MY_WORK : projectId;
  if (!bot?.coordinator || !pageId) return null;
  return (
    <>
      {pageId === MY_WORK && <MemoryEditor key={JSON.stringify(accountId)} accountId={accountId} />}
      <PageTabs pageId={pageId} />
    </>
  );
}
