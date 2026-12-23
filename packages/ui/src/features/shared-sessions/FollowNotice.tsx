import type { ReactNode } from 'react';
import { CloudOffIcon, EyeOffIcon, KeyRoundIcon, LockIcon, WifiOffIcon } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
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
    case 'removed':
      return {
        icon: <LockIcon />,
        title: 'You no longer have access',
        text: 'Your access to this project ended. Any private fork you made stays yours.',
      };
    case 'key-changed':
      return {
        icon: <KeyRoundIcon />,
        title: 'This worker’s key changed',
        text: `Check the new key with ${owner ?? 'your teammate'} before you open this session again.`,
      };
  }
}

/** What stands in for the conversation while there is none to show. */
export function FollowNotice({ status, owner }: { status: FollowStatus; owner?: string }) {
  const { icon, title, text } = noticeOf(status, owner);
  return (
    <div
      role="status"
      data-testid={`shared-session-${status}`}
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 p-6 text-center"
    >
      <span aria-hidden="true" className="mb-2 text-muted-foreground [&_svg]:size-5">
        {icon}
      </span>
      <p className="font-medium">{title}</p>
      <p className="max-w-sm text-sm text-balance text-muted-foreground">{text}</p>
    </div>
  );
}
