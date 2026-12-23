import { useEffect, useRef, useState } from 'react';
import { connectDestination, type DestinationClient, type MoveDestination } from './destinations';
import { describeProblem } from './review-rules';

/** One connection, to the worker picked last: a slower answer from an earlier pick is closed. */
export function useWorkerConnection(onConnect: () => void) {
  const [client, setClient] = useState<DestinationClient>();
  const [failed, setFailed] = useState<string>();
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
    onConnect();
    setFailed(undefined);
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
      if (turn === latest.current) setFailed(describeProblem(e).title);
    }
    return undefined;
  }
  return { client, connect, failed };
}
