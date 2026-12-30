import type { ProviderCliStatus } from '@qlan-ro/mainframe-types';

export function isProviderCliStatus(value: unknown): value is ProviderCliStatus {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<ProviderCliStatus>;
  return typeof v.adapterId === 'string' && typeof v.updateAvailable === 'boolean';
}

const agoWords = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const [count, unit] =
    minutes < 60
      ? [minutes, 'minute']
      : minutes < 1440
        ? [Math.round(minutes / 60), 'hour']
        : [Math.round(minutes / 1440), 'day'];
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
};

/** What the line under the programs says of them all. */
export function updatesNote(statuses: ProviderCliStatus[], checking: boolean, now: number): string {
  if (statuses.some(({ updateAvailable, update }) => updateAvailable || update))
    return 'Updates run on the worker, not on this phone. Running sessions keep their version until they restart.';
  const all = statuses.length === 1 ? 'It' : statuses.length === 2 ? 'Both' : 'All';
  const [is, was] = statuses.length === 1 ? ['is', 'was'] : ['are', 'were'];
  const known = statuses.every(({ latestVersion, checkFailed }) => latestVersion && !checkFailed);
  const oldest = Math.min(...statuses.map(({ checkedAt }) => checkedAt ?? NaN));
  if (checking)
    return known && oldest
      ? `${all} ${was} up to date ${agoWords(now - oldest)}. Checking again…`
      : 'Checking for updates…';
  return known ? `${all} ${is} up to date.` : 'Couldn’t check for updates.';
}

export const MANUAL_UNKNOWN_LEAD = "Mainframe can't tell how this program was installed. Run this in a terminal:";
export const MANUAL_PERMISSION_LEAD =
  'The install looks owned by another user or needs administrator rights. Run this in a terminal instead:';
export const UPDATE_SUCCEEDED_NOTE =
  'Running sessions keep the previous version until they restart. The model list has been refreshed.';

/** The last `maxLines` non-empty lines of the update output; the running view is a tail, not a log. */
export function tailLines(output: string, maxLines: number): string {
  const lines = output.split('\n').filter((line) => line.trim().length > 0);
  return lines.slice(-maxLines).join('\n');
}
