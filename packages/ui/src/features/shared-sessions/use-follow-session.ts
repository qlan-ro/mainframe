import { useEffect, useState } from 'react';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { formatShareError, type FollowPort, type FollowStatus, type SharedFrame } from './types';

export function useFollowSession(port: FollowPort, share: CloudShare) {
  const [event, setEvent] = useState<SharedFrame | FollowStatus>('connecting');
  const [forking, setForking] = useState(false);
  const [forkError, setForkError] = useState('');

  useEffect(() => port.subscribe(share, setEvent), [port, share]);

  const frame = typeof event === 'string' ? null : event;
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

  return {
    frame,
    status: typeof event === 'string' ? event : ('live' as const),
    writing,
    canFork,
    forking,
    forkError,
    fork,
  };
}
