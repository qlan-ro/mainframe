/** How launches found in the project's own files are listed: what starts something first, the rest on request. */
import { useState } from 'react';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';

/** A workspace of many packages would fill the panel with its `dev` scripts. */
const FIRST_SCRIPTS = 6;

const isScript = (config: LaunchConfiguration) => config.source?.file === 'package.json';

/** The rows to show, and what the row under them says when it shows or hides the rest. */
export function useLaunchList(configs: LaunchConfiguration[], statuses: Record<string, LaunchProcessStatus>) {
  const [all, setAll] = useState(false);
  const scripts = configs.filter(isScript);
  const first = new Set(scripts.filter((config) => config.source?.start).slice(0, FIRST_SCRIPTS));
  const ran = ({ name }: LaunchConfiguration) => (statuses[name] ?? 'stopped') !== 'stopped';
  const short = configs.filter((config) => !isScript(config) || first.has(config) || ran(config));
  const files = [...new Set(configs.flatMap((config) => config.source?.file ?? []))];
  return {
    shown: all ? configs : short,
    more: short.length < configs.length ? (all ? 'Show fewer' : `All ${scripts.length} scripts…`) : null,
    all,
    toggle: () => setAll(!all),
    from: files.length > 0 ? `From ${files.join(' and ')}` : null,
  };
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
