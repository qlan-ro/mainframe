/** An agent's command is cut after ten minutes, so these commands end by themselves first and continue on the next call. */
const LIMIT_SECONDS = 570;

export const outOfTime = () => !process.stdout.isTTY && process.uptime() > LIMIT_SECONDS;
