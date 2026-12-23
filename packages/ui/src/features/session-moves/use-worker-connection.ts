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

  async function connect(dest: MoveDestination | undefined) {
    const turn = ++latest.current;
    setError(undefined);
    setClient(undefined);
    if (!dest) return;
    try {
      const next = await connectDestination(dest);
      if (turn === latest.current) setClient(next);
      else next.close();
    } catch (e) {
      if (turn === latest.current) setError(describeProblem(e));
    }
  }
  return { client, connect };
}
