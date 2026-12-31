import { checkCanvas, checkLocalPaths, loadAreas, uncoveredAreas } from '../../design/tools/check.mjs';
import { ADVICE, checkInstances, isStale } from '../../design/tools/instances.mjs';

/** The Design check of pr-design.yml. `stale` is what a capture settles, `problems` what it cannot. */
export function designState(root, changed, { noVisibleChange = false } = {}) {
  const areas = loadAreas(root);
  const found = [...checkCanvas(areas, root), ...checkLocalPaths(root), ...checkInstances(root)];
  const uncovered = noVisibleChange ? [] : uncoveredAreas(areas, changed);
  return {
    stale: found.filter(isStale),
    problems: found.filter((problem) => !isStale(problem) && problem !== ADVICE),
    uncovered: uncovered.map(
      ({ area, files }) =>
        `${area.name}: ${files[0]}${files.length > 1 ? ` and ${files.length - 1} more` : ''} changed without a board` +
        `${area.brief ? ` or ${area.brief}` : ''}. No visible change? Label the PR \`design: none\` and pass --no-visible-change.`,
    ),
  };
}
