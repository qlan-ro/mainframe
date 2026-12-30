import { useEffect, useState } from 'react';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { formatShareError, isFrame, type FollowPort, type SharedStreamEvent } from './types';

export function useFollowSession(port: FollowPort, share: CloudShare) {
  const [event, setEvent] = useState<SharedStreamEvent>('connecting');
  const [attempt, setAttempt] = useState(0);
  const [forking, setForking] = useState(false);
  const [forkError, setForkError] = useState('');

  useEffect(() => port.subscribe(share, setEvent), [port, share, attempt]);

  const frame = isFrame(event) ? event : null;
  const writing = frame?.rows.some((row) => !row.complete) ?? false;
  const canFork = !forking && (frame?.rows.some((row) => row.complete) ?? false);

  async function fork() {
    if (!frame || !canFork) return;
    setForking(true);
    setForkError('');
    try {
      await port.fork(share, frame.revision);
    } catch (error) {
      setForkError(formatShareError(error, 'Couldn’t save a private fork.'));
    }
    setForking(false);
  }

  async function trust() {
    if (typeof event === 'string' || isFrame(event)) return;
    await port.trust(event.peer);
    setEvent('connecting');
    setAttempt((n) => n + 1);
  }

  return {
    frame,
    /** Why there is no conversation to show. */
    absence: isFrame(event) ? null : event,
    trust,
    writing,
    canFork,
    forking,
    forkError,
    fork,
  };
}
