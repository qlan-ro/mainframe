/** An agent's command is cut after ten minutes, so these commands end by themselves first and continue on the next call. */
const LIMIT_SECONDS = 570;
/** Room for the check that starts last. */
const RESERVE_SECONDS = 120;

export const outOfTime = () => !process.stdout.isTTY && process.uptime() > LIMIT_SECONDS;

/** How long a check may still wait for its turn. */
export function secondsLeft() {
  const left = LIMIT_SECONDS - RESERVE_SECONDS - process.uptime();
  return process.stdout.isTTY ? 24 * 3600 : Math.max(0, Math.floor(left));
}
