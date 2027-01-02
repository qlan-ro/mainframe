import { requestConfirm } from '@/lib/confirm-bridge';
import type { LayoutStore } from './layout';
import type { RunTab } from './run-pane';

export type ArtifactLocation = { projectId: string } & (
  { draftId: string } | { artifactId: string; version?: number; membershipId: string; cloudProjectId: string }
);

type Pending = { kind: 'draft' | 'shared'; discard: () => void };
const pageClosers = new WeakMap<object, () => Promise<boolean>>();
const pending = new WeakMap<ArtifactLocation, Pending>();

export function registerPageClose(owner: object, close: () => Promise<boolean>) {
  pageClosers.set(owner, close);
  return () => {
    if (pageClosers.get(owner) === close) pageClosers.delete(owner);
  };
}

export function afterPageClose(owner: object, move: () => void) {
  const close = pageClosers.get(owner);
  if (!close) return move();
  void close().then((ready) => {
    if (!ready || pageClosers.get(owner) !== close) return;
    pageClosers.delete(owner);
    move();
  });
}

export function markArtifactDirty(target: ArtifactLocation, change?: Pending) {
  if (change) pending.set(target, change);
  else pending.delete(target);
}

export function unsavedIn(tabs: readonly RunTab[]) {
  return tabs.flatMap(({ artifact, title }) => {
    const change = artifact && pending.get(artifact);
    return artifact && change ? [{ artifact, title, change }] : [];
  });
}

/** Asks once about the unsaved text in these tabs, and drops it when the answer is yes. True when nothing keeps them open. */
export async function discardArtifacts(tabs: readonly RunTab[], unchanged = () => true): Promise<boolean> {
  const edits = unsavedIn(tabs);
  if (!edits.length) return true;
  const what =
    edits.length > 1 ? 'unsaved text' : edits[0]!.change.kind === 'draft' ? 'unsaved edits' : 'unposted comment';
  const confirmed = await requestConfirm({
    title: 'Discard ' + what + '?',
    name: edits.map((edit) => edit.title).join(', '),
    confirmLabel: 'Discard',
    cancelLabel: 'Keep editing',
    destructive: true,
  });
  if (!confirmed || !unchanged() || edits.some((e) => pending.get(e.artifact) !== e.change)) return false;
  for (const { artifact, change } of edits) {
    change.discard();
    pending.delete(artifact);
  }
  return true;
}

export function guardArtifacts(get: () => LayoutStore, paneId: string, tabId: string) {
  const { run } = get();
  const tabs = run?.panes.find((p) => p.id === paneId)?.tabs.filter((t) => t.id === tabId) ?? [];
  const artifact = tabs[0]?.artifact;
  const close = artifact && pageClosers.get(artifact);
  if (!unsavedIn(tabs).length && !close) return false;
  void discardArtifacts(tabs, () => get().run === run).then((discarded) => {
    if (!discarded) return;
    const remove = () => get().closeRunTab(paneId, tabId);
    if (artifact) afterPageClose(artifact, remove);
    else remove();
  });
  return true;
}
