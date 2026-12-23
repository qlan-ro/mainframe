import { useState, type ReactNode } from 'react';
import { CloudOffIcon, EyeOffIcon, LockIcon, MonitorSmartphoneIcon, WifiOffIcon } from 'lucide-react';
import type { RelayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { DeviceCode, TrustDeviceDialog } from '../device-trust';
import type { FollowStatus } from './types';

type Notice = { icon: ReactNode; title: string; text: string };

function noticeOf(status: FollowStatus, owner: string | undefined): Notice {
  const worker = owner ? `${owner}’s worker` : 'The other worker';
  switch (status) {
    case 'connecting':
      return { icon: <Spinner />, title: 'Connecting…', text: `Waiting for ${owner ? worker : 'the other worker'}.` };
    case 'offline':
      return {
        icon: <WifiOffIcon />,
        title: `${worker} is offline`,
        text: 'The conversation stays on that worker, so it can’t be shown now. It opens again when the worker is back.',
      };
    case 'disconnected':
      return {
        icon: <CloudOffIcon />,
        title: 'Can’t reach Mainframe Cloud',
        text: 'Your access can’t be checked, so the conversation is hidden. It opens again when you’re connected.',
      };
    case 'ended':
      return {
        icon: <EyeOffIcon />,
        title: 'Sharing ended',
        text: `${owner ?? 'The owner'} no longer shares this session with you. Any private fork you made stays yours.`,
      };
    case 'changed':
      return {
        icon: <EyeOffIcon />,
        title: 'This conversation changed',
        text: `${owner ? `${owner}’s` : 'The'} session no longer holds the conversation that was shared with you, so sharing ended. Any private fork you made stays yours.`,
      };
    case 'removed':
      return {
        icon: <LockIcon />,
        title: 'You no longer have access',
        text: 'Your access to this project ended. Any private fork you made stays yours.',
      };
  }
}

interface PlaceholderProps extends Notice {
  testId: string;
  children?: ReactNode;
}

function Placeholder({ icon, title, text, testId, children }: PlaceholderProps) {
  return (
    <div
      role="status"
      data-testid={testId}
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 overflow-auto p-6 text-center"
    >
      <span aria-hidden="true" className="mb-2 text-muted-foreground [&_svg]:size-5">
        {icon}
      </span>
      <p className="font-medium">{title}</p>
      <p className="max-w-sm text-sm text-balance text-muted-foreground">{text}</p>
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}

/** What stands in for the conversation while there is none to show. */
export function FollowNotice({ status, owner }: { status: FollowStatus; owner?: string }) {
  return <Placeholder {...noticeOf(status, owner)} testId={`shared-session-${status}`} />;
}

interface DeviceNoticeProps {
  refusal: RelayRefusal;
  owner?: string;
  onTrust: () => Promise<void>;
}

/** Stands in for the conversation until both people trust each other's device. */
export function DeviceNotice({ refusal, owner = 'your teammate', onTrust }: DeviceNoticeProps) {
  const [checking, setChecking] = useState(false);
  const shared = { icon: <MonitorSmartphoneIcon />, testId: `shared-session-${refusal.reason}` };
  if (refusal.reason === 'waiting-for-owner')
    return (
      <Placeholder
        {...shared}
        title={`Waiting for ${owner} to trust your device`}
        text={`Ask ${owner} to open Share on this session and compare this code with you. It opens within a minute after that.`}
      >
        <DeviceCode code={refusal.code} />
      </Placeholder>
    );
  return (
    <Placeholder
      {...shared}
      title={`Check ${owner}’s device`}
      text="This session is on a device you haven’t opened anything from before. Compare a code first."
    >
      <Button size="sm" data-testid="shared-session-check-device" onClick={() => setChecking(true)}>
        Check device…
      </Button>
      {checking && (
        <TrustDeviceDialog name={owner} code={refusal.code} onTrust={onTrust} onClose={() => setChecking(false)} />
      )}
    </Placeholder>
  );
}
