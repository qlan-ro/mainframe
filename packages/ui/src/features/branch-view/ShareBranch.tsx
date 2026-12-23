import { useMemo } from 'react';
import { Share2 } from 'lucide-react';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { mfToast } from '@/lib/toast';
import { useChatTitle } from '../chat/orchestration/use-session-items';
import { useCloudAccount } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { useWaitingDevices } from '../device-trust';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { ShareDialog, type ShareOutcome } from '../shared-sessions';
import { closeShareDialog, useShareRequest, type ShareRequest } from './navigation';
import { shareControls } from './publish';
import { refreshShares, shareOfChat, useProjectShares } from './shares';
import { useShareAction } from './use-share-action';

export function ShareBranchItem({ chatId }: { chatId: string }) {
  const { label, state, run } = useShareAction(chatId);
  if (state.kind === 'unavailable') return null;
  return (
    <ContextMenuItem data-testid="sessions-ctx-share" onSelect={run}>
      <Share2 /> <span className="min-w-0 truncate">{label}</span>
    </ContextMenuItem>
  );
}

const DONE: Record<ShareOutcome, string> = {
  shared: 'Shared read-only.',
  changed: 'Access updated.',
  stopped: 'Sharing stopped. Forks people already made stay with them.',
};

function RequestedShare({ request }: { request: ShareRequest }) {
  const { scope, chatId } = request;
  const port = useDaemonPort();
  const { status, shares, members, error } = useProjectShares(scope);
  const controls = useMemo(() => shareControls(scope, port), [scope, port]);
  const title = useChatTitle(chatId ?? '');
  const share = chatId === undefined ? request.share : shareOfChat(shares, scope, chatId);
  const devices = useWaitingDevices(port, scope.project, share?.sourceId);
  return (
    <ShareDialog
      controls={controls}
      chatId={chatId}
      share={share ?? null}
      title={title}
      projectName={scope.projectName}
      membershipId={scope.member}
      members={members}
      devices={devices}
      status={status}
      loadError={error}
      onRetry={() => void refreshShares(scope).catch(() => undefined)}
      onClose={closeShareDialog}
      onDone={(outcome) => {
        closeShareDialog();
        mfToast.success(DONE[outcome]);
      }}
    />
  );
}

/** The app's one Share dialog. It closes by itself when the person signs out or loses the project. */
export function BranchHost() {
  const account = useCloudAccount((s) => s.account);
  const request = useShareRequest((s) => s.request);
  const work = useSharedWork(request?.scope.localId);
  if (!request || request.scope.account !== account || work?.project?.membershipId !== request.scope.member)
    return null;
  return <RequestedShare key={request.chatId ?? request.share.id} request={request} />;
}
