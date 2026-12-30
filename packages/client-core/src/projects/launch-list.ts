/** How launches found in the project's own files are listed: what starts something first, the rest on request. Pure. */
import type { LaunchConfiguration } from '@qlan-ro/mainframe-types';

/** A workspace of many packages would fill the list with its `dev` scripts. */
const FIRST_SCRIPTS = 6;

type Listed = Pick<LaunchConfiguration, 'name' | 'source'>;

const isScript = (config: Listed) => config.source?.file === 'package.json';

/** The rows to show, what the row under them says when it shows or hides the rest, and the files they come from. */
export function launchList<T extends Listed>(configs: readonly T[], hasRun: (name: string) => boolean, all: boolean) {
  const scripts = configs.filter(isScript);
  const first = new Set(scripts.filter((config) => config.source?.start).slice(0, FIRST_SCRIPTS));
  const short = configs.filter((config) => !isScript(config) || first.has(config) || hasRun(config.name));
  const files = [...new Set(configs.flatMap((config) => config.source?.file ?? []))];
  return {
    shown: all ? [...configs] : short,
    more: short.length < configs.length ? (all ? 'Show fewer' : `All ${scripts.length} scripts…`) : null,
    from: files.length > 0 ? `From ${files.join(' and ')}` : null,
  };
}
