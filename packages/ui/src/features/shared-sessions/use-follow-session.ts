import { useCallback, useEffect, useRef, useState } from 'react';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShareDetail, CloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import {
  canForkFrame,
  formatShareError,
  hasStreamingRow,
  type SharedFrame,
  type SharedSessionPort,
  type SharedStreamEvent,
} from './types';

export interface FollowSessionInput {
  api: CloudSharesApi;
  membershipId: string;
  port: Pick<SharedSessionPort, 'subscribe' | 'fork'>;
  shareId: string;
  onRevoked?: (shareId: string) => void;
  onForked?: (share: CloudShareDetail) => void;
  onClose: () => void;
}

export type FollowStatus = 'loading' | 'connecting' | 'live' | 'offline' | 'revoked' | 'unavailable';

function unavailableMessage(error: unknown): string {
  if (error instanceof CloudError && (error.status === 403 || error.status === 404)) {
    return 'This shared session is unavailable.';
  }
  return formatShareError(error, 'This shared session is unavailable.');
}

function useShareDetailLoad(api: CloudSharesApi, shareId: string) {
  const [detail, setDetail] = useState<CloudShareDetail | null>(null);
  const [frame, setFrame] = useState<SharedFrame | null>(null);
  const [status, setStatus] = useState<FollowStatus>('loading');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    void api.get(shareId).then(
      (found) => {
        if (!active) return;
        setDetail(found);
        setStatus('connecting');
      },
      (err) => {
        if (!active) return;
        setDetail(null);
        setFrame(null);
        setStatus('unavailable');
        setLoadError(unavailableMessage(err));
      },
    );
    return () => {
      active = false;
    };
  }, [api, shareId]);

  return { detail, frame, setFrame, status, setStatus, loadError, setLoadError };
}

function useShareStream(
  detail: CloudShareDetail | null,
  port: Pick<SharedSessionPort, 'subscribe'>,
  onEvent: (event: SharedStreamEvent) => void,
) {
  const unsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!detail) return;
    let active = true;
    let revokedSync = false;
    const unsubscribe = port.subscribe(detail, (event) => {
      if (!active) return;
      if (event === 'revoked') {
        revokedSync = true;
        unsubRef.current?.();
        unsubRef.current = null;
      }
      onEvent(event);
    });
    if (revokedSync) unsubscribe();
    else unsubRef.current = unsubscribe;
    return () => {
      active = false;
      unsubRef.current?.();
      unsubRef.current = null;
    };
  }, [detail, onEvent, port]);
}

function useFollowActions(
  input: FollowSessionInput,
  detail: CloudShareDetail | null,
  frame: SharedFrame | null,
  canFork: boolean,
  isOwner: boolean,
  onRevokedLocally: () => void,
) {
  const [actionError, setActionError] = useState('');
  const [forking, setForking] = useState(false);
  const [forked, setForked] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const fork = useCallback(async () => {
    if (!detail || !frame || !canFork) return;
    setForking(true);
    setActionError('');
    try {
      await input.port.fork(detail, frame.revision);
      setForked(true);
      input.onForked?.(detail);
    } catch (err) {
      setActionError(formatShareError(err, 'Couldn’t save a private fork.'));
    } finally {
      setForking(false);
    }
  }, [canFork, detail, frame, input]);

  const revoke = useCallback(async () => {
    if (!detail || !isOwner || revoking || forking) return;
    setRevoking(true);
    setActionError('');
    try {
      await input.api.revoke(detail.id);
      onRevokedLocally();
      input.onRevoked?.(detail.id);
      input.onClose();
    } catch (err) {
      setActionError(formatShareError(err, 'Couldn’t stop sharing this session.'));
    } finally {
      setRevoking(false);
    }
  }, [detail, forking, input, isOwner, onRevokedLocally, revoking]);

  return { actionError, forking, forked, revoking, fork, revoke };
}

export function useFollowSession(input: FollowSessionInput) {
  const { detail, frame, setFrame, status, setStatus, loadError, setLoadError } = useShareDetailLoad(
    input.api,
    input.shareId,
  );

  const handleEvent = useCallback(
    (event: SharedStreamEvent) => {
      if (event === 'key-changed') {
        setFrame(null);
        setLoadError('The device key changed. Verify the new key with your teammate before sharing again.');
        setStatus('unavailable');
        return;
      }
      if (event === 'offline' || event === 'revoked') {
        setFrame(null);
        setStatus(event);
        return;
      }
      setFrame(event);
      setStatus('live');
    },
    [setFrame, setStatus, setLoadError],
  );

  useShareStream(detail, input.port, handleEvent);

  const isOwner = Boolean(detail && detail.ownerId === input.membershipId);
  const onRevokedLocally = useCallback(() => {
    setFrame(null);
    setStatus('revoked');
  }, [setFrame, setStatus]);

  const rawCanFork = Boolean(detail && status === 'live' && canForkFrame(frame));
  const actions = useFollowActions(input, detail, frame, rawCanFork, isOwner, onRevokedLocally);
  const canFork = rawCanFork && !actions.forking && !actions.revoking;
  const streaming = status === 'live' && hasStreamingRow(frame);

  return { detail, frame, status, loadError, isOwner, canFork, streaming, ...actions };
}
