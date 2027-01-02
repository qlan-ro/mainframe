/** Who starts a packed app must not change it: a debugger or a switched off sandbox would act as Mainframe. */

/** None. macOS hands over links and files as events, and the updater starts the app without options. */
const ALLOWED_OPTIONS: readonly string[] = [];

/** Only tools that install Electron read these, and some people set them for every program. */
const FOR_INSTALLERS =
  /^ELECTRON_(MIRROR|NIGHTLY_MIRROR|CUSTOM_(DIR|FILENAME|VERSION)|CACHE|SKIP_BINARY_DOWNLOAD|(GET|BUILDER|INSTALL)_.*)$/;

/** The option or variable this start must end for. Never its value, which may be a secret. */
export function refusedStart(options: readonly string[], env: NodeJS.ProcessEnv): string | null {
  const option = options.find((given) => !ALLOWED_OPTIONS.includes(given));
  if (option !== undefined) return option.startsWith('-') ? option.split('=', 1)[0]! : 'an argument';
  return Object.keys(env).find((name) => /^ELECTRON_/i.test(name) && !FOR_INSTALLERS.test(name)) ?? null;
}

/** Common in a developer's shell, and no reason to end. The fuses ignore the first ones, Chromium would use the last. */
const IGNORED = ['NODE_OPTIONS', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED', 'SSLKEYLOGFILE'];

export function dropIgnored(env: NodeJS.ProcessEnv): void {
  for (const name of IGNORED) delete env[name];
}
