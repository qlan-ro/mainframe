import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { liveWorkspace } from '../project-workers/workspace-access';
import { useMemo, useState } from 'react';
import { loadOnOpen, usePreload } from '@/lib/load-on-open';
import { mfToast } from '@/lib/toast';
import { useChatTitle } from '../chat/orchestration/use-session-items';
import { useCloudAccount } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';
import { useWaitingDevices } from '../device-trust';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import type { ShareOutcome } from '../shared-sessions';
import { useChatShareStatus, useListedTitle } from './chat-status';
import { closeShareDialog, useShareRequest, type ShareRequest } from './navigation';
import { shareControls } from './publish';
import { refreshShares, shareOfChat, useProjectShares } from './shares';

const ShareDialog = loadOnOpen(
  () => import('../shared-sessions/ShareDialog').then((m) => m.ShareDialog),
  closeShareDialog,
);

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
  const sharing = useChatShareStatus(scope.localId, chatId);
  const share = chatId === undefined ? request.share : shareOfChat(shares, scope, chatId, sharing.status);
  const [initial] = useState(sharing.entry);
  const server = liveWorkspace(getActiveDaemon().id);
  const waiting = chatId && (!sharing.status || sharing.entry === initial);
  const mismatch = sharing.status?.state === 'live' && !share;
  const refused = sharing.status?.state === 'blocked';
  const failed = sharing.failed || mismatch || refused;
  const listed = useListedTitle(scope.localId, share ? undefined : chatId);
  const devices = useWaitingDevices(port, scope.project, share?.sourceId);
  return (
    <ShareDialog
      controls={controls}
      chatId={chatId}
      share={share ?? null}
      title={title ?? share?.title}
      listed={share ? (share.title ?? null) : listed}
      projectName={scope.projectName}
      membershipId={scope.member}
      members={members}
      devices={devices}
      restricted={server?.projectWide === false}
      grants={server?.grantedMembershipIds}
      status={status !== 'ready' ? status : waiting && !sharing.failed ? 'loading' : failed ? 'failed' : 'ready'}
      loadError={error || (refused ? 'Fork this conversation to share it.' : 'Couldn’t confirm who has access.')}
      onRetry={() => {
        sharing.reload();
        void refreshShares(scope).catch(() => undefined);
      }}
      onClose={closeShareDialog}
      onDone={(outcome) => {
        closeShareDialog();
        sharing.reload();
        mfToast.success(DONE[outcome]);
      }}
    />
  );
}

/** The app's one Share dialog. It closes by itself when the person signs out or loses the project. */
export function BranchHost() {
  usePreload(ShareDialog);
  const account = useCloudAccount((s) => s.account);
  const request = useShareRequest((s) => s.request);
  const projects = useSharedWork()?.snapshot?.projects;
  const seated = projects?.some(({ membershipId }) => membershipId === request?.scope.member);
  if (!request || request.scope.account !== account || !seated) return null;
  return <RequestedShare key={request.chatId ?? request.share.id} request={request} />;
}
