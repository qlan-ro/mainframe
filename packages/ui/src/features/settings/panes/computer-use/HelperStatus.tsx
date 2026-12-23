import { useState } from 'react';
import type { ComputerHelperStatus, ComputerPermission, ComputerState } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/error-message';
import { useHost } from '@/lib/host';
import { SettingRow } from '../shared/SettingRow';

/** By what they are for: macOS renamed the second one twice. */
const PERMISSIONS: Record<ComputerPermission, string> = {
  screenRecording:
    'Screen recording. macOS allows it for the whole screen, but the helper captures only the app’s window.',
  accessibility: 'Control of other apps, to press buttons and type.',
  unknown: 'Another permission. Update Mainframe to see which.',
};

type PermissionPage = Exclude<ComputerPermission, 'unknown'>;

/** The permissions with a page of their own in System Settings. */
const PAGES: Record<PermissionPage, string> = {
  screenRecording: 'screen recording',
  accessibility: 'control of other apps',
};

const hasPage = (permission: ComputerPermission): permission is PermissionPage => permission in PAGES;

interface HelperStatusProps {
  state: ComputerState;
  app: ComputerHelperStatus;
  starting: boolean;
  mac: string;
}

function awayText(app: ComputerHelperStatus, starting: boolean, mac: string): string {
  if (app === 'missing') return 'This copy of Mainframe doesn’t include it. Install Mainframe again to get it.';
  if (app === 'failed') return 'It closed several times in a row, so Mainframe stopped starting it.';
  if (starting || app === 'starting') return 'Starting…';
  if (app === 'running')
    return 'It’s running, but Mainframe can’t connect to it yet. Restart Mainframe if it stays so.';
  return `Not running. Restart Mainframe on ${mac} to start it.`;
}

function statusText({ state, app, starting, mac }: HelperStatusProps): string {
  switch (state.state) {
    case 'helperIncompatible':
      return `It has another version than Mainframe. Restart Mainframe on ${mac} to fix that.`;
    case 'unconfirmed':
      return `Confirm in the panel on ${mac}’s screen that you want this on.`;
    case 'permissionMissing':
      return app === 'running'
        ? 'It needs permission from macOS. Start with “Show setup”, which asks macOS for it. After that, the helper is listed in System Settings:'
        : `It needs permission from macOS. On ${mac}, open System Settings, then Privacy & Security, and allow the helper:`;
    case 'helperMissing':
    case 'off':
      return awayText(app, starting, mac);
    default:
      return 'Ready';
  }
}

interface MissingProps {
  missing: ComputerPermission[];
  /** Absent where the page can't be opened from here. */
  onOpen?: (permission: PermissionPage) => void;
}

function MissingPermissions({ missing, onOpen }: MissingProps) {
  return (
    <ul className="mt-1 flex list-disc flex-col gap-1 pl-4">
      {missing.map((permission) => (
        <li key={permission}>
          {PERMISSIONS[permission] ?? PERMISSIONS.unknown}{' '}
          {onOpen && hasPage(permission) && (
            <Button
              variant="link"
              size="xs"
              className="-my-1 px-0"
              aria-label={`Open System Settings for ${PAGES[permission]}`}
              data-testid={`computer-use-open-${permission}`}
              onClick={() => onOpen(permission)}
            >
              Open settings
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The signed helper app that asks the person and touches the screen. Its buttons need this Mac's own helper. */
export function HelperStatus(props: HelperStatusProps) {
  const { state, app } = props;
  const helper = useHost().computerHelper;
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<void>) => {
    setError(null);
    action().catch((e: unknown) => setError(errorMessage(e)));
  };
  const missing = state.state === 'permissionMissing' ? state.missing : [];
  const canOpen = app === 'running';
  return (
    <SettingRow
      label="Helper"
      testId="computer-use-helper"
      error={error}
      description={
        <div role="status" data-state={state.state}>
          <p>{statusText(props)}</p>
          {missing.length > 0 && (
            <MissingPermissions
              missing={missing}
              onOpen={canOpen ? (permission) => run(() => helper.openPermission(permission)) : undefined}
            />
          )}
        </div>
      }
    >
      {canOpen && missing.length > 0 && (
        <Button variant="outline" size="sm" data-testid="computer-use-setup" onClick={() => run(helper.openSetup)}>
          Show setup
        </Button>
      )}
      {app === 'failed' && state.state === 'helperMissing' && (
        <Button variant="outline" size="sm" data-testid="computer-use-try-again" onClick={() => run(helper.tryAgain)}>
          Try again
        </Button>
      )}
    </SettingRow>
  );
}
