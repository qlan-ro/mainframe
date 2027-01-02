import type { QuitWork } from '@qlan-ro/mainframe-types';
import { z } from 'zod';

const AnswerSchema = z.object({
  pid: z.number().int().nonnegative(),
  sessions: z.array(z.object({ title: z.string(), project: z.string().nullable() })),
  automation: z.object({ name: z.string(), at: z.number() }).nullable(),
});

/** What a quit stops: null for nothing, for another app's daemon and for one that does not say. */
export async function quitWork(port: number, owns: (pid: number) => boolean): Promise<QuitWork | null> {
  try {
    const answer = await fetch(`http://127.0.0.1:${port}/api/quit-work`, {
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    });
    const { pid, ...work } = AnswerSchema.parse(await answer.json());
    return owns(pid) && (work.sessions.length > 0 || work.automation) ? work : null;
  } catch {
    return null;
  }
}
