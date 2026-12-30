import { useState } from 'react';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { launchList } from '@qlan-ro/mainframe-client-core/projects/launch-list';

export function useLaunchList(configs: LaunchConfiguration[], statuses: Record<string, LaunchProcessStatus>) {
  const [all, setAll] = useState(false);
  const hasRun = (name: string) => (statuses[name] ?? 'stopped') !== 'stopped';
  return { ...launchList(configs, hasRun, all), all, toggle: () => setAll(!all) };
}

/** A launch's name with the place it was found in after it. */
export function LaunchName({ config }: { config: LaunchConfiguration }) {
  const { source } = config;
  if (!source) return config.name;
  const place = config.name.slice(source.title.length);
  return (
    <>
      {source.title}
      {place && <span className="ml-1 text-muted-foreground">{place}</span>}
    </>
  );
}
