import { useEffect, useState } from 'react';
import { create } from 'zustand';

/** An unsaved edit and the text it started from. Kept in memory, so leaving the page loses nothing. */
interface Draft {
  text: string;
  base: string;
}

const useDrafts = create<Record<string, Draft | undefined>>(() => ({}));
const put = (key: string, draft?: Draft) => useDrafts.setState({ [key]: draft });

function finishSave(key: string, draft: Draft) {
  const latest = useDrafts.getState()[key];
  if (latest?.text === draft.text) put(key);
  else if (latest?.base === draft.base) put(key, { ...latest, base: draft.text });
}

export interface InstructionDraft {
  text: string;
  dirty: boolean;
  /** Someone saved another text since this edit began. */
  stale: boolean;
  busy: boolean;
  saved: boolean;
  error: string;
  change: (text: string) => void;
  discard: () => void;
  /** Keeps this edit and accepts that saving replaces the newer text. */
  keep: () => void;
  save: () => Promise<void>;
}

/** `key` names the text, its project and its reader. `persist` saves over `current`. */
export function useInstructionDraft(
  key: string,
  current: string,
  persist: (text: string) => Promise<void>,
): InstructionDraft {
  const draft = useDrafts((s) => s[key]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const matched = !busy && draft?.text === current;
  useEffect(() => {
    if (matched && useDrafts.getState()[key] === draft) put(key);
  }, [key, draft, matched]);
  const stale = !busy && !!draft && !matched && draft.base !== current;
  async function save() {
    if (!draft || stale || busy) return;
    setBusy(true);
    setError('');
    try {
      await persist(draft.text);
      finishSave(key, draft);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save the instructions.');
    }
    setBusy(false);
  }
  return {
    text: draft?.text ?? current,
    dirty: !!draft,
    stale,
    busy,
    saved: matched || (saved && !draft),
    error: draft && !matched ? error : '',
    change: (text) => {
      const base = draft?.base ?? current;
      setSaved(false);
      setError('');
      put(key, text === base ? undefined : { text, base });
    },
    discard: () => {
      setError('');
      put(key);
    },
    keep: () => put(key, draft && { ...draft, base: current }),
    save,
  };
}
