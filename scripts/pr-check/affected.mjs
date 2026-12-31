/** Test files run here at most, about four minutes of UI tests. GitHub runs all of them. */
const TEST_FILE_LIMIT = 120;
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

/** The shared types reach every test through one index file. Whoever names what a changed file exports is close to it. */
function usersOfTypes(repo, changed) {
  const names = changed
    .filter(({ status, path }) => status !== 'D' && /^packages\/types\/src\/.*\.ts$/.test(path))
    .flatMap(({ path }) => [
      ...repo.git('show', `HEAD:${path}`).matchAll(/^export (?:const|type|interface|function|class|enum) (\w+)/gm),
    ])
    .map(([, name]) => name);
  return names.length ? repo.grep(names.join('|'), 'packages') : [];
}

/** Tests that read source files or fixtures from disk. No import graph links them to a change. */
const diskReaders = (repo, dir) =>
  repo.grep('node:fs|production-sources|contrast-sources', dir).filter((path) => /\.test\.tsx?$/.test(path));

/** Of the tests that import a changed file the closest ones, and every test that reads from disk. */
export function selectTests(repo, { dir, affected, changed, limit = TEST_FILE_LIMIT }) {
  let closest = affected;
  if (affected.length > limit) {
    const near = [...changed.map(({ path }) => path), ...usersOfTypes(repo, changed)];
    closest = affected
      .map((test) => ({ test, shared: Math.max(...near.map((path) => sharedFolders(test, path))) }))
      .sort((a, b) => b.shared - a.shared)
      .slice(0, limit)
      .map(({ test }) => test);
  }
  const run = [...new Set([...closest, ...diskReaders(repo, dir)])];
  return { run, left: affected.filter((test) => !run.includes(test)).length };
}

/**
 * The changed crates with their few direct users, and `left`: the other crates a change reaches. A file outside every
 * crate, such as Cargo.lock, reaches them all. `crates` is `cargo metadata`'s package list, with `dir` relative to the repository.
 */
export function cratesToTest(crates, changed) {
  const holds = ({ dir }, path) => path.startsWith(`${dir}/`);
  const own = crates.filter((crate) => changed.some((path) => holds(crate, path))).map(({ name }) => name);
  const usersOf = (name) => crates.filter((crate) => crate.dependencies.includes(name)).map((crate) => crate.name);
  const tested = own.flatMap((name) => {
    const users = usersOf(name).filter((user) => !TOP_CRATES.includes(user));
    return users.length > DEPENDENT_LIMIT ? [] : users;
  });
  const run = [...new Set([...own, ...tested])].sort();
  const shared = changed.some((path) => !crates.some((crate) => holds(crate, path)));
  const reached = new Set(shared ? crates.map(({ name }) => name) : own);
  for (const name of reached) for (const user of usersOf(name)) reached.add(user);
  return { run, left: [...reached].filter((name) => !run.includes(name)).sort() };
}
