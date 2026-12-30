/** Which worker a chat is being taken over on, so it can be finished or cleaned up after a restart. IDs only. */
const KEY = 'mf:take-overs';

function read(): Record<string, string> {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!found || typeof found !== 'object') return {};
    return Object.fromEntries(Object.entries(found).filter(([, worker]) => typeof worker === 'string'));
  } catch {
    return {};
  }
}

function write(places: Record<string, string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(places));
  } catch {
    /* Without storage the person chooses the worker again. */
  }
}

export const takeOverPlaces = {
  of: (offerId: string): string | undefined => read()[offerId],
  on: (workerId: string) =>
    Object.entries(read()).flatMap(([offerId, worker]) => (worker === workerId ? [offerId] : [])),
  save: (offerId: string, workerId: string) => write({ ...read(), [offerId]: workerId }),
  drop(offerId: string) {
    const places = read();
    delete places[offerId];
    write(places);
  },
};
