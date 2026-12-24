/** The footer's avatar (D50, D67): opens Account and workers, and shows when the active worker needs attention. */
import { CircleUserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { openSettings } from '@/features/settings/open-settings';
import { cn } from '@/lib/utils';
import { cloudConfigured, useCloudAccount } from '../cloud/account';
import { useKnownCloud } from '../cloud/known';
import { useActiveDaemon } from './active-daemon-context';
import { ConnDot } from './daemon-status';
import { useDaemonStatus } from './use-daemon-status';

export function AccountButton({ selected }: { selected: boolean }) {
  const profile = useCloudAccount((s) => s.account?.profile);
  const restoring = useCloudAccount((s) => s.restoring);
  const saved = useKnownCloud((s) => s.known?.profile);
  const { target } = useActiveDaemon();
  const status = useDaemonStatus()(target.id);
  const name = (profile ?? (restoring ? saved : undefined))?.name;
  const signedOut = cloudConfigured() ? 'Signed out' : undefined;
  const label = ['Account and workers', name ?? signedOut].filter(Boolean).join(' · ');
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size="icon-sm"
        data-testid="sidebar-account"
        data-tut="daemon"
        aria-label={label}
        aria-pressed={selected}
        className={cn('relative text-muted-foreground', selected && 'bg-chrome-chip hover:bg-chrome-chip')}
        onClick={() => openSettings('account')}
      >
        {name ? (
          <span
            data-testid="sidebar-account-initial"
            className="flex size-5 items-center justify-center rounded-full bg-accent-fill text-xs font-semibold text-primary-foreground"
          >
            {Array.from(name)[0]?.toUpperCase()}
          </span>
        ) : (
          <CircleUserRound aria-hidden className="size-4" />
        )}
        {/* Always rendered: the end-to-end readiness wait reads its label. */}
        <span
          className={
            status === 'connected' ? 'sr-only' : 'absolute right-0.5 bottom-0.5 flex rounded-full bg-sidebar p-px'
          }
        >
          <ConnDot status={status} />
        </span>
      </Button>
    </Hint>
  );
}
