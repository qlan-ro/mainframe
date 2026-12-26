/** Which windows of this app are open. A crash or a quit frees a window's lock, where a stored flag would stay. */
const PREFIX = 'mf:window:';
const locks = (): LockManager | undefined => (typeof navigator === 'undefined' ? undefined : navigator.locks);

let windowId = '';
export const thisWindow = (): string => windowId;

export function openWindow(): void {
  windowId = crypto.randomUUID();
  void locks()?.request(`${PREFIX}${windowId}`, () => new Promise<never>(() => {}));
}
openWindow();

export async function liveWindows(): Promise<ReadonlySet<string>> {
  const { held = [] } = (await locks()?.query()) ?? {};
  const names = held.flatMap(({ name }) => (name?.startsWith(PREFIX) ? [name.slice(PREFIX.length)] : []));
  return new Set([...names, windowId]);
}

const busy = new Set<string>();

/** Runs `act` as the only one with `name`, in every window; undefined when somebody has it already. */
export async function alone<T>(name: string, act: () => Promise<T | undefined>): Promise<T | undefined> {
  if (busy.has(name)) return undefined;
  busy.add(name);
  try {
    const manager = locks();
    if (!manager) return await act();
    return await manager.request(name, { ifAvailable: true }, (lock) => (lock ? act() : undefined));
  } finally {
    busy.delete(name);
  }
}
