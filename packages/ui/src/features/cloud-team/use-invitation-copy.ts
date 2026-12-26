import { useEffect, useState } from 'react';
import { create as createStore } from 'zustand';
import type { CloudApi, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { mfToast } from '@/lib/toast';
import { retainInvitation } from './invitation-links';
import { invitationName, nameInvitation } from './invitation-names';
import { useMounted } from './use-team';

const COPIED_MS = 4000;
const useCopied = createStore<{ id?: string }>(() => ({}));

/** True for a moment after this link went to the clipboard, for its row to say so. */
export function useJustCopied(id: string) {
  useEffect(() => () => useCopied.setState((s) => (s.id === id ? { id: undefined } : s)), [id]);
  return useCopied((s) => s.id === id);
}

let fading: ReturnType<typeof setTimeout> | undefined;
function markCopied(id: string) {
  clearTimeout(fading);
  useCopied.setState({ id });
  fading = setTimeout(() => useCopied.setState({ id: undefined }), COPIED_MS);
}

async function copyLink(id: string, link: string, saved: boolean) {
  try {
    await navigator.clipboard.writeText(link);
    markCopied(id);
  } catch {
    mfToast.error(
      saved
        ? 'Couldn’t copy the link. Try Copy link again.'
        : 'Couldn’t copy or save the link. Replace it to try again.',
    );
  }
}

/** The new link keeps the name that says who the old one was for. */
async function withdrawOld(api: CloudApi, project: CloudProject, oldId: string, newId: string) {
  nameInvitation(project.membershipId, newId, invitationName(project.membershipId, oldId));
  try {
    await api.revoke(project.id, oldId);
    nameInvitation(project.membershipId, oldId, '');
  } catch {
    mfToast.error('The old link may still work. Withdraw it from Members.');
  }
}

/** Makes links and puts them on the clipboard, one at a time. */
export function useInvitationCopy(api: CloudApi | null, project: CloudProject, created: () => void) {
  const [busy, setBusy] = useState(false);
  const mounted = useMounted();

  /** With `replaced`, the new link takes the place of that one. */
  async function create(replaced?: string) {
    if (!api || busy) return;
    setBusy(true);
    try {
      const next = await api.invite(project.id);
      const saved = await retainInvitation(project, next);
      if (!mounted.current) return;
      if (replaced) await withdrawOld(api, project, replaced, next.id);
      if (!mounted.current) return;
      await copyLink(next.id, next.link, !!saved);
      created();
    } catch {
      mfToast.error('Couldn’t create the invitation link. Try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return { busy, create, copy: (id: string, link: string) => copyLink(id, link, true) };
}
