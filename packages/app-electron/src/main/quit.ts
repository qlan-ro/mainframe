import { isWaiting, keepArrival, takeArrival } from './handover';
import type { QuitWork } from '@qlan-ro/mainframe-types';

/** A page that is up takes the question at once. */
const TAKEN_WITHIN = 5000;
const LOOK_AGAIN = 100;
/** The Mac says once that it is going down. When another app stops that, a later quit asks again. */
const MAC_ENDS_WITHIN = 60_000;

export interface QuitNeeds {
  work(): Promise<QuitWork | null>;
  /** Tells the page that a question waits, and shows the window. */
  announce(): void;
  /** Quits again, this time for good. */
  end(): void;
  wait?(ms: number): Promise<void>;
  now?(): number;
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Asks in the window before a quit that would stop agents. A page that does not answer never keeps the app open. */
export function quitting({ work, announce, end, wait = pause, now = Date.now }: QuitNeeds) {
  let ending = false;
  let asking = false;
  let macEnds = -Infinity;

  async function taken(): Promise<boolean> {
    const deadline = now() + TAKEN_WITHIN;
    while (isWaiting('quit') && now() < deadline) await wait(LOOK_AGAIN);
    return takeArrival('quit') === null;
  }

  async function ask(): Promise<void> {
    asking = true;
    const found = await work();
    if (found) {
      keepArrival('quit', found);
      announce();
    }
    const asked = found ? await taken() : false;
    asking = false;
    if (!asked) quitNow();
  }

  function quitNow(): void {
    if (ending) return;
    ending = true;
    end();
  }

  return {
    quitNow,
    isEnding: () => ending,
    macIsEnding: () => void (macEnds = now()),
    /** For Electron's `before-quit`. True lets the quit go on. */
    request(): boolean {
      if (now() - macEnds < MAC_ENDS_WITHIN) ending = true;
      if (!ending && !asking) void ask();
      return ending;
    },
  };
}
