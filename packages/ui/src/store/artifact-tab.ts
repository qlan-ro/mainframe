import { requestConfirm } from '@/lib/confirm-bridge';
import type { LayoutStore } from './layout';

export type ArtifactLocation = { projectId: string } & (
  { draftId: string } | { artifactId: string; version?: number; membershipId: string; cloudProjectId: string }
);

type Pending = { kind: 'draft' | 'shared'; discard: () => void };
const pending = new WeakMap<ArtifactLocation, Pending>();

export function markArtifactDirty(target: ArtifactLocation, change?: Pending) {
  if (change) pending.set(target, change);
  else pending.delete(target);
}

export function guardArtifacts(get: () => LayoutStore, paneId: string, tabId?: string) {
  const { run } = get();
  const tabs = run?.panes.find((p) => p.id === paneId)?.tabs.filter((t) => !tabId || t.id === tabId) ?? [];
  const edits = tabs.flatMap(({ artifact, title }) => {
    const change = artifact && pending.get(artifact);
    return artifact && change ? [{ artifact, title, change }] : [];
  });
  if (!edits.length) return false;
  const what =
    edits.length > 1 ? 'unsaved text' : edits[0]!.change.kind === 'draft' ? 'unsaved edits' : 'unposted comment';
  void requestConfirm({
    title: 'Discard ' + what + '?',
    name: edits.map((edit) => edit.title).join(', '),
    confirmLabel: 'Discard',
    cancelLabel: 'Keep editing',
    destructive: true,
  }).then((confirmed) => {
    if (!confirmed || get().run !== run || edits.some((e) => pending.get(e.artifact) !== e.change)) return;
    for (const { artifact, change } of edits) {
      change.discard();
      pending.delete(artifact);
    }
    if (tabId) get().closeRunTab(paneId, tabId);
    else get().closePane(paneId);
  });
  return true;
}
