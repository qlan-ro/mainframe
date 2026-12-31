/** Test files run here at most, about four minutes of UI tests. GitHub runs all of them. */
export const TEST_FILE_LIMIT = 120;
/** A crate used by more crates than this says little about any one of them. */
const DEPENDENT_LIMIT = 5;
/** They use nearly every crate and take the longest, so only their own changes test them here. */
const TOP_CRATES = ['mainframe-server', 'mainframe-daemon'];

function sharedFolders(a, b) {
  const [left, right] = [a.split('/').slice(0, -1), b.split('/').slice(0, -1)];
  let count = 0;
  while (count < left.length && left[count] === right[count]) count++;
  return count;
}

/** They read every source file, so any change can break them. */
const reach = (test) => (/-audit\.test\./.test(test) ? Infinity : 0);

/** The affected test files closest to the change. A root file such as package.json is close to none. */
export function closestTests(tests, changed, limit = TEST_FILE_LIMIT) {
  if (tests.length <= limit) return tests;
  return tests
    .map((test) => ({ test, near: Math.max(reach(test), ...changed.map((path) => sharedFolders(test, path))) }))
    .filter(({ near }) => near > 0)
    .sort((a, b) => b.near - a.near)
    .slice(0, limit)
    .map(({ test }) => test);
}

/** `crates` is `cargo metadata`'s package list, with `dir` relative to the repository. */
export function cratesToTest(crates, changed) {
  const own = crates.filter(({ dir }) => changed.some((path) => path.startsWith(`${dir}/`))).map(({ name }) => name);
  const users = own.flatMap((name) => {
    const direct = crates
      .filter((crate) => crate.dependencies.includes(name) && !TOP_CRATES.includes(crate.name))
      .map((crate) => crate.name);
    return direct.length > DEPENDENT_LIMIT ? [] : direct;
  });
  return [...new Set([...own, ...users])].sort();
}
