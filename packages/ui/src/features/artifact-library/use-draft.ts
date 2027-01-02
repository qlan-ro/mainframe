import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import type { ArtifactDraft } from '@/lib/api/artifacts';
import { errorMessage } from './draft-files';
import { type DraftSource, isUnreachable } from './draft-source';

interface Loaded {
  draft?: ArtifactDraft;
  error?: string;
  /** Why the worker holding the draft can't be used; its contents are dropped meanwhile. */
  unavailable?: string;
}

export function useDraft(source: DraftSource, draftId: string) {
  const [state, setState] = useState<Loaded>({});
  const [attempt, again] = useReducer((n: number) => n + 1, 0);
  const guarded = useMemo(() => {
    const guard = <T>(request: Promise<T>) =>
      request.catch((e: unknown) => {
        if (isUnreachable(e)) setState({ unavailable: errorMessage(e, 'The worker is unavailable.') });
        throw e;
      });
    return {
      ...source,
      get: (id: string) => guard(source.get(id)),
      edit: (...args: Parameters<DraftSource['edit']>) => guard(source.edit(...args)),
      previous: (id: string) => guard(source.previous(id)),
      undo: (...args: Parameters<DraftSource['undo']>) => guard(source.undo(...args)),
      keep: (...args: Parameters<DraftSource['keep']>) => guard(source.keep(...args)),
    };
  }, [source]);
  useEffect(() => {
    let current = true;
    guarded.get(draftId).then(
      (draft) => {
        if (current) setState({ draft });
      },
      (e: unknown) => {
        if (current && !isUnreachable(e)) setState({ error: errorMessage(e, 'Couldn’t load this draft.') });
      },
    );
    return () => {
      current = false;
    };
  }, [guarded, draftId, attempt]);
  const reload = () => {
    if (!state.draft) setState({});
    again();
  };
  /** Reads the latest revision while the open one stays on screen. */
  const refresh = useCallback(() => {
    guarded.get(draftId).then(
      (draft) => setState({ draft }),
      (e: unknown) => console.warn('[useDraft] Could not refresh the draft', e),
    );
  }, [guarded, draftId]);
  return { ...state, source: guarded, reload, refresh, update: (draft: ArtifactDraft) => setState({ draft }) };
}
