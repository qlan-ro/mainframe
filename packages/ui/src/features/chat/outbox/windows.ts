let manager: LockManager | undefined;
const name = (id: string) => 'mf:window:' + id;
const owner = crypto.randomUUID();
export const thisWindow = () => owner;
let ready = false;
export const canWrite = () => ready;

export const opened = new Promise<void>((resolve) => {
  const fallback = () => {
    manager = undefined;
    ready = true;
    resolve();
  };
  try {
    manager = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!manager) return fallback();
    void manager
      .request(name(owner), () => {
        ready = true;
        resolve();
        return new Promise<never>(() => {});
      })
      .catch(fallback);
  } catch {
    fallback();
  }
});

export async function whileAbsent(id: string, take: () => void): Promise<void> {
  if (!manager) return take();
  await manager.request(name(id), { ifAvailable: true }, (lock) => {
    if (lock) take();
  });
}
