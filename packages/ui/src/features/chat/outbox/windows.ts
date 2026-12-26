const manager = typeof navigator === 'undefined' ? undefined : navigator.locks;
const name = (id: string) => 'mf:window:' + id;
const owner = crypto.randomUUID();
export const thisWindow = () => owner;
let ready = !manager;
export const canWrite = () => ready;

export const opened = new Promise<void>((resolve, reject) => {
  if (!manager) return resolve();
  void manager
    .request(name(owner), () => {
      ready = true;
      resolve();
      return new Promise<never>(() => {});
    })
    .catch(reject);
});

export async function whileAbsent(id: string, take: () => void): Promise<void> {
  if (!manager) return take();
  await manager.request(name(id), { ifAvailable: true }, (lock) => {
    if (lock) take();
  });
}
