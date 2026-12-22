import { useCallback, useEffect, useRef, useState } from 'react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare, CloudShareAudience, CloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { AudienceMode } from './ShareAudience';
import {
  createShareRequestId,
  formatShareError,
  requestSpent,
  type SharedFrame,
  type SharedSessionPort,
} from './types';

export interface ShareReviewInput {
  api: CloudSharesApi;
  membershipId: string;
  port: Pick<SharedSessionPort, 'preview' | 'share'>;
  chatId: string;
  onShared?: (share: CloudShare) => void;
  onClose: () => void;
}

function buildAudience(mode: AudienceMode, selectedIds: readonly string[]): CloudShareAudience | null {
  if (mode === 'project') return { audience: 'project' };
  if (mode === 'selected' && selectedIds.length > 0) {
    return { audience: 'selected', membershipIds: [...selectedIds].sort() };
  }
  return null;
}

function usePreviewLoad(
  api: CloudSharesApi,
  port: Pick<SharedSessionPort, 'preview'>,
  chatId: string,
  reloadTick: number,
) {
  const loadKey = `${chatId}:${reloadTick}`;
  const [state, setState] = useState<{
    key: string;
    frame: SharedFrame | null;
    members: CloudMember[];
    error: string;
  }>({ key: '', frame: null, members: [], error: '' });

  useEffect(() => {
    let active = true;
    void Promise.all([port.preview(chatId), api.members()]).then(
      ([frame, members]) => {
        if (active) setState({ key: loadKey, frame, members, error: '' });
      },
      (err) => {
        if (active) {
          setState({
            key: loadKey,
            frame: null,
            members: [],
            error: formatShareError(err, 'Couldn’t load branch preview.'),
          });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [api, port, chatId, loadKey]);

  const loading = state.key !== loadKey;
  return {
    frame: loading ? null : state.frame,
    members: loading ? [] : state.members,
    loading,
    error: loading ? '' : state.error,
  };
}

function useShareSubmit(
  port: Pick<SharedSessionPort, 'share'>,
  chatId: string,
  frame: SharedFrame | null,
  audience: CloudShareAudience | null,
  acknowledged: boolean,
  onShared: ((share: CloudShare) => void) | undefined,
  onClose: () => void,
) {
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const requestRef = useRef<{ key: string; id: string } | null>(null);

  const reset = useCallback(() => {
    setSubmitError('');
    requestRef.current = null;
  }, []);

  const clearError = useCallback(() => setSubmitError(''), []);

  const submit = useCallback(async () => {
    if (!frame || !audience || !acknowledged || busy) return;
    const key = JSON.stringify([chatId, frame.revision, audience]);
    const requestId = requestRef.current?.key === key ? requestRef.current.id : createShareRequestId();
    requestRef.current = { key, id: requestId };
    setBusy(true);
    setSubmitError('');
    try {
      const created = await port.share(chatId, frame.revision, audience, requestId);
      onShared?.(created);
      onClose();
    } catch (err) {
      if (requestSpent(err)) requestRef.current = null;
      setSubmitError(formatShareError(err, 'Couldn’t share this branch.'));
    } finally {
      setBusy(false);
    }
  }, [acknowledged, audience, busy, chatId, frame, onClose, onShared, port]);

  return { busy, submitError, submit, reset, clearError };
}

export function useShareReview({ api, membershipId, port, chatId, onShared, onClose }: ShareReviewInput) {
  const [reloadTick, setReloadTick] = useState(0);
  const [mode, setMode] = useState<AudienceMode>('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const { frame, members, loading, error: loadError } = usePreviewLoad(api, port, chatId, reloadTick);

  const otherMembers = members.filter((m) => m.membershipId !== membershipId);
  const audience = buildAudience(mode, selectedIds);
  const { busy, submitError, submit, reset, clearError } = useShareSubmit(
    port,
    chatId,
    frame,
    audience,
    acknowledged,
    onShared,
    onClose,
  );
  const canSubmit = Boolean(frame && audience && acknowledged && !busy && !loading);

  const reload = useCallback(() => {
    reset();
    setAcknowledged(false);
    setReloadTick((n) => n + 1);
  }, [reset]);

  const changeMode = useCallback(
    (next: AudienceMode) => {
      clearError();
      setMode(next);
    },
    [clearError],
  );

  const toggleMember = useCallback(
    (id: string) => {
      clearError();
      setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
    },
    [clearError],
  );

  return {
    frame,
    otherMembers,
    loading,
    loadError,
    mode,
    selectedIds,
    acknowledged,
    busy,
    submitError,
    canSubmit,
    reload,
    changeMode,
    toggleMember,
    setAcknowledged,
    submit,
  };
}
