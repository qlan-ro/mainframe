import type { CliInstallMethod, ProviderCliStatus } from '@qlan-ro/mainframe-types';

export function isProviderCliStatus(value: unknown): value is ProviderCliStatus {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<ProviderCliStatus>;
  return typeof v.adapterId === 'string' && typeof v.updateAvailable === 'boolean';
}

const INSTALL_METHOD_LABEL: Record<CliInstallMethod, string> = {
  homebrew: 'Homebrew',
  npm: 'npm',
  pnpm: 'pnpm',
  bun: 'Bun',
  native: 'native installer',
  unknown: 'unknown install',
};

export function installMethodLabel(method: CliInstallMethod): string {
  return INSTALL_METHOD_LABEL[method] ?? INSTALL_METHOD_LABEL.unknown;
}

/** "Latest 2.2.0" when behind, "Up to date" when a latest is known, else "Latest unknown". */
export function latestLabel(status: ProviderCliStatus): string {
  if (status.updateAvailable && status.latestVersion) return `Latest ${status.latestVersion}`;
  return status.latestVersion ? 'Up to date' : 'Latest unknown';
}

export const MANUAL_UNKNOWN_LEAD = "Mainframe can't tell how this CLI was installed. Run this in a terminal:";
export const MANUAL_PERMISSION_LEAD =
  'The install looks owned by another user or needs administrator rights. Run this in a terminal instead:';
export const UPDATE_SUCCEEDED_NOTE =
  'Running sessions keep the previous version until they restart. The model list has been refreshed.';

/** The last `maxLines` non-empty lines of the update output; the running view is a tail, not a log. */
export function tailLines(output: string, maxLines: number): string {
  const lines = output.split('\n').filter((line) => line.trim().length > 0);
  return lines.slice(-maxLines).join('\n');
}
