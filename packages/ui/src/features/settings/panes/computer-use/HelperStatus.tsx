import type { ComputerPermission, ComputerState } from '@qlan-ro/mainframe-types';
import { SettingRow } from '../shared/SettingRow';

/** By what they are for: macOS renamed the second one twice. */
const PERMISSIONS: Record<ComputerPermission, string> = {
  screenRecording:
    'Screen recording. macOS allows it for the whole screen, but the helper captures only the app’s window.',
  accessibility: 'Control of other apps, to press buttons and type.',
  unknown: 'Another permission. Update Mainframe to see which.',
};

function statusText(state: ComputerState['state'], starting: boolean): string {
  if (state === 'helperIncompatible')
    return 'It has another version than Mainframe. Restart Mainframe there to fix that.';
  if (state === 'permissionMissing')
    return 'macOS has to allow it more. On that Mac, open System Settings, then Privacy & Security, and allow the helper:';
  if (state === 'helperMissing' || state === 'off')
    return starting ? 'Starting…' : 'Not running. Restart Mainframe there to start it.';
  return 'Ready';
}

/** The signed helper app that asks the person and touches the screen. */
export function HelperStatus({ state, starting }: { state: ComputerState; starting: boolean }) {
  return (
    <SettingRow
      label="Helper"
      testId="computer-use-helper"
      description={
        <div role="status" data-state={state.state}>
          <p>{statusText(state.state, starting)}</p>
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
