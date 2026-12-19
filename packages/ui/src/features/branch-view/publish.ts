import { createCloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { liveWorkspace, isWorkspace } from '../project-workers/workspace-access';
import { daemonWs } from '@/lib/daemon/ws-client';
import { createCloudSharesApi, type CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { createCloudSignalsApi } from '@qlan-ro/mainframe-client-core/api/cloud-signals';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { Account } from '../cloud/account';
import { projectAccess } from '../cloud/workspace';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import type { SharedSessionPort } from '../shared-sessions';
import { review, view, type Origin } from './projection';
import { encode } from './frames';
import { serveView } from './connection';
import { isMoved } from '../session-moves/status';

type Grant = Origin & { shareId: string; member: string; project: string; worker: string };
const updates = new EventTarget();
function key(account: Account) {
  return 'mf:branch-views:' + JSON.stringify([getActiveDaemon().id, account.profile.id]);
}

function list(account: Account): Grant[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key(account)) ?? '[]');
    return Array.isArray(data) ? data.filter((item) => item && item.worker === getActiveDaemon().id) : [];
  } catch {
    return [];
  }
}

function save(account: Account, grant: Grant, remove = false) {
  const rows = list(account).filter((g) => g.shareId !== grant.shareId);
  if (!remove) rows.push(grant);
  localStorage.setItem(key(account), JSON.stringify(rows));
  updates.dispatchEvent(new Event('change'));
}

/** Any account's live share of this chat on the active worker. */
export function isLiveShared(chatId: string) {
  const prefix = 'mf:branch-views:' + JSON.stringify([getActiveDaemon().id]).slice(0, -1) + ',';
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    if (!name?.startsWith(prefix)) continue;
    try {
      const rows: unknown = JSON.parse(localStorage.getItem(name) ?? '[]');
      if (Array.isArray(rows) && rows.some((g: Partial<Grant> | null) => g?.chatId === chatId)) return true;
    } catch {
      return true;
    }
  }
  return false;
}

async function notMoved(chatId: string) {
  const moved = await isMoved(chatId).catch(() => {
    throw new Error('Couldn’t check whether this session moved. Try again.');
  });
  if (moved) throw new Error('This session continues on another worker and can’t be shared.');
}

function snapshot(chatId: string, localId: string) {
  const controller = chatControllerRegistry.get(chatId);
  if (!controller) throw new Error('Reopen the session before sharing.');
  return review(controller.getState(), chatId, localId);
}

export function publisher(
  account: Account,
  localId: string,
  member: string,
): Pick<SharedSessionPort, 'preview' | 'share'> {
  let reviewed: ReturnType<typeof review> | undefined;
  const worker = getActiveDaemon().id;
  return {
    async preview(chatId) {
      await notMoved(chatId);
      reviewed = snapshot(chatId, localId);
      return reviewed.frame;
    },
    async share(chatId, revision, audience, requestId) {
      const access = projectAccess(localId);
      if (access?.account !== account || access.project.membershipId !== member || getActiveDaemon().id !== worker)
        throw new Error('Project access changed. Reopen this session.');
      await notMoved(chatId);
      const { origin, frame } = snapshot(chatId, localId);
      if (
        !reviewed ||
        reviewed.frame.revision !== revision ||
        JSON.stringify(reviewed.origin) !== JSON.stringify(origin) ||
        JSON.stringify(frame.rows) !== JSON.stringify(reviewed.frame.rows)
      )
        throw new Error('The session changed. Review it again.');
      const api = createCloudSharesApi(account.transport, access.project.id);
      const source = liveWorkspace(worker);
      if (isWorkspace(worker) && source?.projectId !== access.project.id)
        throw new Error('This workspace belongs to a different project.');
      const input = { ...audience, sourceId: 'branch_' + requestId, requestId };
      const result = source
        ? await createCloudWorkersApi(account.transport, access.project.id).createShare(source.id, input)
        : await api.create(input);
      try {
        if (getActiveDaemon().id !== worker || projectAccess(localId)?.project.membershipId !== member)
          throw new Error('The active worker changed.');
        save(account, { ...origin, member, worker, project: access.project.id, shareId: result.id });
      } catch (error) {
        await api.revoke(result.id);
        throw error;
      }
      return result;
    },
  };
}

function serve(account: Account, g: Grant, port: number, onStop: () => void, onGone: () => void) {
  const api = createCloudSignalsApi(account.transport, g.project, g.shareId);
  let closed = false;
  let timer: ReturnType<typeof setTimeout>;
  function authorized() {
    const access = projectAccess(g.localId);
    return (
      !closed &&
      daemonWs.connected &&
      !account.signal.aborted &&
      access?.account === account &&
      access.project.membershipId === g.member &&
      getActiveDaemon().id === g.worker
    );
  }
  const peers = recipients(g, port, api, authorized, stop);
  function stop() {
    if (closed) return;
    closed = true;
    onStop();
    clearTimeout(timer);
    peers.close();
  }
  async function poll() {
    if (!authorized()) return stop();
    try {
      const offers = await api.pending();
      if (!authorized()) return stop();
      peers.accept(offers);
    } catch (error) {
      stop();
      if (error instanceof CloudError && error.status === 404) onGone();
      return;
    }
    if (!closed) timer = setTimeout(() => void poll(), 1800);
  }
  void poll();
  return stop;
}

function recipients(
  g: Grant,
  port: number,
  api: ReturnType<typeof createCloudSignalsApi>,
  authorized: () => boolean,
  stop: () => void,
) {
  const peers = new Map<string, ReturnType<typeof serveView>>();
  let last: Uint8Array | undefined;
  let detach: (() => void) | undefined;
  function close() {
    detach?.();
    detach = undefined;
    last = undefined;
    for (const peer of [...peers.values()]) peer.stop();
  }
  function update(data: Uint8Array) {
    last = data;
    for (const peer of peers.values()) peer.send(data);
  }
  function accept(offers: Awaited<ReturnType<typeof api.pending>>) {
    for (const offer of offers) {
      const id = offer.connectionId;
      if (peers.has(id)) continue;
      detach ??= watch(g, port, authorized, update, stop);
      const peer = serveView(
        api,
        offer,
        () => (authorized() ? last : undefined),
        () => peers.delete(id),
      );
      peers.set(id, peer);
    }
    if (!peers.size) close();
  }
  return { close, accept };
}

function watch(g: Grant, port: number, authorized: () => boolean, send: (data: Uint8Array) => void, stop: () => void) {
  const controller = chatControllerRegistry.getOrCreate(g.chatId, port);
  const release = controller.holdActive();
  const unsubscribe = controller.subscribeLive();
  let running = true;
  let queued: ReturnType<typeof setTimeout> | undefined;
  let previous: string | undefined;
  function refresh() {
    queued = undefined;
    if (!running) return;
    if (!authorized() || chatControllerRegistry.get(g.chatId) !== controller) return stop();
    const state = controller.getState();
    if (state.loadState.type !== 'ready') return;
    try {
      const frame = view(state, g);
      const serialized = JSON.stringify(frame);
      if (previous === serialized) return;
      previous = serialized;
      send(encode({ ...frame, revision: crypto.randomUUID() }));
    } catch {
      stop();
    }
  }
  const unlisten = controller.subscribeState(() => {
    queued ??= setTimeout(refresh, 70);
  });
  void controller.load().then(refresh, stop);
  return () => {
    running = false;
    clearTimeout(queued);
    unlisten();
    unsubscribe();
    release();
  };
}

export function manageShares(account: Account, port: number) {
  const stops = new Map<string, () => void>();
  function reconcile() {
    const grants = !daemonWs.connected
      ? []
      : list(account).filter((g) => projectAccess(g.localId)?.project.membershipId === g.member);
    for (const [id, stop] of stops) {
      if (!grants.some((g) => g.shareId === id)) {
        stop();
        stops.delete(id);
      }
    }
    for (const g of grants) {
      if (!stops.has(g.shareId))
        stops.set(
          g.shareId,
          serve(
            account,
            g,
            port,
            () => stops.delete(g.shareId),
            () => save(account, g, true),
          ),
        );
    }
  }
  reconcile();
  updates.addEventListener('change', reconcile);
  const disconnect = daemonWs.subscribeConnection(reconcile);
  const timer = setInterval(reconcile, 3000);
  return () => {
    disconnect();
    clearInterval(timer);
    updates.removeEventListener('change', reconcile);
    for (const stop of stops.values()) stop();
  };
}

export function ownedOrigin(account: Account, share: CloudShare) {
  return list(account).find(
    (g) => g.shareId === share.id && g.member === share.ownerId && g.project === share.projectId,
  );
}
