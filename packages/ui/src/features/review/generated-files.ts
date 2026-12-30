const LOCKFILES = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'bun.lock',
  'deno.lock',
  'Cargo.lock',
  'Gemfile.lock',
  'Podfile.lock',
  'Pipfile.lock',
  'poetry.lock',
  'uv.lock',
  'composer.lock',
  'pubspec.lock',
  'mix.lock',
  'flake.lock',
  'go.sum',
  'Package.resolved',
  'packages.lock.json',
  'gradle.lockfile',
]);
const MADE =
  /\.(?:gen|generated|g|pb)\.[a-z]+$|_pb2?(?:_grpc)?\.(?:d\.ts|[a-z]+)$|\.min\.(?:js|css)$|\.(?:js|css)\.map$/i;

/** A file that a tool writes and nobody reads, told by its name. */
export function isGenerated(path: string): boolean {
  const folders = path.split('/');
  const name = folders.pop()!;
  return LOCKFILES.has(name) || MADE.test(name) || folders.includes('__generated__');
}
