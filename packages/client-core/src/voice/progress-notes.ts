import { PROGRESS_EVERY_MS } from './limits';

export const STILL_WORKING = 'The agent is working on it.';

/** What the voice is told of the agent's work, so that it can answer "how is it going" by itself. */
export class ProgressNotes {
  private working = false;
  /** Steps of the turn before: the chat goes on counting them until the new message is in it. */
  private earlier = 0;
  private notedAt = 0;

  /** The note this news is worth, if any. */
  next(running: boolean, steps: number, now: number): string | null {
    const started = running && !this.working;
    this.working = running;
    if (!running) return null;
    this.earlier = started ? steps : Math.min(this.earlier, steps);
    const taken = steps - this.earlier;
    if (!started && (taken === 0 || now - this.notedAt < PROGRESS_EVERY_MS)) return null;
    this.notedAt = now;
    return started ? STILL_WORKING : `The agent is still working. Steps taken so far: ${taken}.`;
  }
}
