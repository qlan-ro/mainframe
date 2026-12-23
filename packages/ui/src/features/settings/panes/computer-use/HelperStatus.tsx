import type { ComputerPermission, ComputerState } from '@qlan-ro/mainframe-types';
import { SettingRow } from '../shared/SettingRow';

/** By what they are for: macOS renamed the second one twice. */
const PERMISSIONS: Record<ComputerPermission, string> = {
  screenRecording:
    'Screen recording. macOS allows it for the whole screen, but the helper captures only the app’s window.',
  accessibility: 'Control of other apps, to press buttons and type.',
  unknown: 'Another permission. Update Mainframe to see which.',
};

function statusText(state: ComputerState['state'], starting: boolean, mac: string): string {
  if (state === 'helperIncompatible')
    return `It has another version than Mainframe. Restart Mainframe on ${mac} to fix that.`;
  if (state === 'permissionMissing')
    return `It needs permission from macOS. On ${mac}, open System Settings, then Privacy & Security, and allow the helper:`;
  if (state === 'helperMissing' || state === 'off')
    return starting ? 'Starting…' : `Not running. Restart Mainframe on ${mac} to start it.`;
  return 'Ready';
}

/** The signed helper app that asks the person and touches the screen. */
export function HelperStatus({ state, starting, mac }: { state: ComputerState; starting: boolean; mac: string }) {
  return (
    <SettingRow
      label="Helper"
      testId="computer-use-helper"
      description={
        <div role="status" data-state={state.state}>
          <p>{statusText(state.state, starting, mac)}</p>
          {state.state === 'permissionMissing' && (
            <ul className="mt-1 list-disc pl-4">
              {state.missing.map((permission) => (
                <li key={permission}>{PERMISSIONS[permission] ?? PERMISSIONS.unknown}</li>
              ))}
            </ul>
          )}
        </div>
      }
    />
  );
}
