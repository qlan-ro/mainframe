import { useEffect, useRef, useState } from 'react';
import { connectDestination, type DestinationClient, type MoveDestination } from './destinations';
import { describeProblem, type Problem } from './review-rules';

/** One connection, to the worker picked last: a slower answer from an earlier pick is closed. */
export function useWorkerConnection(setError: (problem: Problem | undefined) => void) {
  const [client, setClient] = useState<DestinationClient>();
  const latest = useRef(0);
  useEffect(() => () => client?.close(), [client]);
  useEffect(
    () => () => {
      latest.current++;
    },
    [],
  );

  /** The connection it opened, or undefined when it failed or another pick overtook it. */
  async function connect(dest: MoveDestination | undefined): Promise<DestinationClient | undefined> {
    const turn = ++latest.current;
    setError(undefined);
    setClient(undefined);
    if (!dest) return undefined;
    try {
      const next = await connectDestination(dest);
      if (turn === latest.current) {
        setClient(next);
        return next;
      }
      next.close();
    } catch (e) {
      if (turn === latest.current) setError(describeProblem(e));
    }
    return undefined;
  }
  return { client, connect };
}
