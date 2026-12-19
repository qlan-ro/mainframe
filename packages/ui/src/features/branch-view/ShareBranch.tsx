import { useEffect, useMemo, useState } from 'react';
import { createCloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { Share2 } from 'lucide-react';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { mfToast } from '@/lib/toast';
import { useSharedWork } from '../cloud/workspace';
import { useCloudAccount, type Account } from '../cloud/account';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { ShareDialog } from '../shared-sessions';
import { publisher } from './publish';

type Target = { localId: string; chatId: string };
type Request = Target & { member: string; project: string; account: Account };
const events = new EventTarget();
export function ShareBranchItem({ localId, chatId }: Target) {
  const work = useSharedWork(localId);
  if (!work?.project) return null;
  const request: Request = {
    localId,
    chatId,
    member: work.project.membershipId,
    account: work.account,
    project: work.project.id,
  };
  return (
    <ContextMenuItem
      data-testid="sessions-ctx-share"
      onSelect={() => events.dispatchEvent(new CustomEvent('share', { detail: request }))}
    >
      <Share2 /> Share…
    </ContextMenuItem>
  );
}

function Preview({ request, close }: { request: Request; close: () => void }) {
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
  const [request, setRequest] = useState<Request>();
  const work = useSharedWork(request?.localId);
  useEffect(() => {
    if (!account) return;
    function open(e: Event) {
      if (e instanceof CustomEvent) setRequest(e.detail as Request);
    }
    events.addEventListener('share', open);
    return () => {
      events.removeEventListener('share', open);
    };
  }, [account]);
  if (!request || request.account !== account || work?.project?.membershipId !== request.member) return null;
  return <Preview key={request.chatId} request={request} close={() => setRequest(undefined)} />;
}
