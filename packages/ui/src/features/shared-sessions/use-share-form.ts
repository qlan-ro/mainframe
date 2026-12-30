import { useRef, useState } from 'react';
import type { CloudShare, CloudShareAudience } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { AudienceMode } from './ShareAudience';
import { formatShareError, requestSpent, shareOutdated, type ShareControls } from './types';

export type ShareOutcome = 'shared' | 'changed' | 'stopped';

export interface ShareFormInput {
  controls: ShareControls;
  /** Absent for a share whose chat this device no longer knows: it can be changed or stopped, not made. */
  chatId?: string;
  share: CloudShare | null;
  onDone: (outcome: ShareOutcome) => void;
}

/** What the form is doing. The dialog holds it, because it must stay open until the answer is in. */
export type ShareBusy = 'save' | 'stop' | null;

function audienceOf(mode: AudienceMode, selected: readonly string[]): CloudShareAudience | null {
  if (mode === 'project') return { audience: 'project' };
  if (mode === 'selected' && selected.length > 0) return { audience: 'selected', membershipIds: [...selected].sort() };
  return null;
}

function sameAudience(share: CloudShare, next: CloudShareAudience): boolean {
  if (share.audience !== next.audience) return false;
  return JSON.stringify([...(share.membershipIds ?? [])].sort()) === JSON.stringify(next.membershipIds ?? []);
}

function useAudience(share: CloudShare | null) {
  const [mode, setMode] = useState<AudienceMode>(share?.audience ?? '');
  const [selected, setSelected] = useState<string[]>(share?.membershipIds ?? []);
  return {
    mode,
    selected,
    setMode,
    toggle: (id: string) => setSelected((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id])),
    adopt(next: CloudShare | null) {
      setMode(next?.audience ?? '');
      setSelected(next?.membershipIds ?? []);
    },
  };
}

/** One request ID per audience, so a retry after a lost answer finds the share the first attempt made. */
function useRequestId() {
  const last = useRef<{ key: string; id: string } | null>(null);
  return {
    of(audience: CloudShareAudience) {
      const key = JSON.stringify(audience);
      if (last.current?.key !== key) last.current = { key, id: crypto.randomUUID() };
      return last.current.id;
    },
    forget() {
      last.current = null;
    },
  };
}

export function useShareForm(
  { controls, chatId, share, onDone }: ShareFormInput,
  busy: ShareBusy,
  setBusy: (busy: ShareBusy) => void,
) {
  const [current, setCurrent] = useState(share);
  const [error, setError] = useState('');
  const audience = useAudience(share);
  const request = useRequestId();
  const next = audienceOf(audience.mode, audience.selected);

  async function catchUp(outdated: CloudShare) {
    const latest = await controls.latest(outdated);
    setCurrent(latest);
    audience.adopt(latest);
    setError(latest ? 'Someone changed who has access. Check it and save again.' : 'Sharing had already ended.');
  }

  async function run(kind: 'save' | 'stop', fallback: string, action: () => Promise<ShareOutcome>) {
    setBusy(kind);
    setError('');
    try {
      onDone(await action());
    } catch (failure) {
      if (requestSpent(failure)) request.forget();
      setError(formatShareError(failure, fallback));
      if (current && shareOutdated(failure)) await catchUp(current).catch(() => undefined);
    }
    setBusy(null);
  }

  function save() {
    if (!next) return;
    void run('save', 'Couldn’t save who has access.', async () => {
      if (current) {
        await controls.change(current, next);
        return 'changed';
      }
      if (!chatId) throw new Error('This session is no longer shared.');
      await controls.share(chatId, next, request.of(next));
      return 'shared';
    });
  }

  function stop() {
    if (!current) return;
    void run('stop', 'Couldn’t stop sharing this session.', async () => {
      await controls.stop(current);
      return 'stopped';
    });
  }

  const canSave = !busy && next !== null && (current ? !sameAudience(current, next) : chatId !== undefined);
  return { current, error, canSave, save, stop, ...audience };
}
