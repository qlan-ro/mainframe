import { useEffect, useMemo, useState } from 'react';
import { createCloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { Share2 } from 'lucide-react';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { mfToast } from '@/lib/toast';
import { useSharedWork } from '../cloud/workspace';
import { useCloudAccount } from '../cloud/account';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { ShareDialog } from '../shared-sessions';
import { publisher } from './publish';
import { shareRequests, useShareAction, type ShareRequest } from './use-share-action';

export function ShareBranchItem({ chatId }: { chatId: string }) {
  const { label, state, run } = useShareAction(chatId);
  if (state.kind === 'unavailable') return null;
  return (
    <ContextMenuItem data-testid="sessions-ctx-share" onSelect={run}>
      <Share2 /> {label}
    </ContextMenuItem>
  );
}

function Preview({ request, close }: { request: ShareRequest; close: () => void }) {
  const { project, account, localId, member, chatId } = request;
  const daemon = useDaemonPort();
  const api = useMemo(() => createCloudSharesApi(account.transport, project), [account, project]);
  const port = useMemo(() => publisher(account, localId, member, daemon), [account, localId, member, daemon]);
  return (
    <ShareDialog
      api={api}
      chatId={chatId}
      port={port}
      membershipId={member}
      onClose={close}
      onShared={() => mfToast.success('Shared read-only. Manage access on Project Home.')}
    />
  );
}

export function BranchHost() {
  const account = useCloudAccount((s) => s.account);
  const [request, setRequest] = useState<ShareRequest>();
  const work = useSharedWork(request?.localId);
  useEffect(() => {
    if (!account) return;
    function open(e: Event) {
      if (e instanceof CustomEvent) setRequest(e.detail as ShareRequest);
    }
    shareRequests.addEventListener('share', open);
    return () => {
      shareRequests.removeEventListener('share', open);
    };
  }, [account]);
  if (!request || request.account !== account || work?.project?.membershipId !== request.member) return null;
  return <Preview key={request.chatId} request={request} close={() => setRequest(undefined)} />;
}
