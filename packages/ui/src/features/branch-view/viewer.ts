import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudSignalsApi } from '@qlan-ro/mainframe-client-core/api/cloud-signals';
import type { CloudShareDetail, CloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { Account } from '../cloud/account';
import { projectAccess } from '../cloud/workspace';
import type { SharedSessionPort, SharedStreamEvent } from '../shared-sessions';
import { follow } from './connection';
import type { Frame } from './frames';
import { ownedOrigin } from './publish';
import { view } from './projection';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';

type Context = { account: Account; api: CloudSharesApi; localId: string; member: string; port: number };

function subscribe(ctx: Context, share: CloudShareDetail, receive: (data: SharedStreamEvent) => void) {
  const { account, api, member, localId } = ctx;
  const signals = createCloudSignalsApi(account.transport, share.projectId, share.id);
  let stopped = false;
  let release: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout>;
  function failed() {
    if (stopped) return;
    receive('offline');
    retry = setTimeout(() => void reconnect(), 2000);
  }
  async function reconnect() {
    try {
      const grant = await api.get(share.id);
      if (stopped) return;
      const access = projectAccess(localId);
      if (
        access?.account !== account ||
        access.project.membershipId !== member ||
        grant.viewerMembershipId !== member ||
        grant.sourceId !== share.sourceId ||
        grant.ownerId !== share.ownerId
      )
        return receive('revoked');
      release = follow(signals, member, receive, failed);
    } catch (error) {
      if (stopped) return;
      if (error instanceof CloudError && [401, 403, 404, 410].includes(error.status)) receive('revoked');
      else failed();
    }
  }
  void reconnect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    release?.();
  };
}

function observeOwn(ctx: Context, share: CloudShareDetail, receive: (event: SharedStreamEvent) => void) {
  const origin = ownedOrigin(ctx.account, share);
  if (!origin) {
    receive('offline');
    return () => {};
  }
  const ctrl = chatControllerRegistry.getOrCreate(origin.chatId, ctx.port);
  const hold = ctrl.holdActive();
  const live = ctrl.subscribeLive();
  let stopped = false;
  function change() {
    if (stopped || !origin) return;
    try {
      receive({ ...view(ctrl.getState(), origin), revision: crypto.randomUUID() });
    } catch {
      receive('offline');
    }
  }
  const unlisten = ctrl.subscribeState(change);
  void ctrl.load().then(change, change);
  return () => {
    stopped = true;
    unlisten();
    live();
    hold();
  };
}

export function viewer(
  ctx: Context,
  save: (frame: Frame, requestId: string) => Promise<void>,
): Pick<SharedSessionPort, 'subscribe' | 'fork'> {
  const sessions = new Map<string, Frame>();
  const requests = new Map<string, string>();
  return {
    subscribe(share, receive) {
      const watch = ctx.member === share.ownerId ? observeOwn : subscribe;
      const detach = watch(ctx, share, (data) => {
        if (typeof data === 'string') sessions.delete(share.id);
        else sessions.set(share.id, data);
        receive(data);
      });
      return () => {
        sessions.delete(share.id);
        detach();
      };
    },
    async fork(share, revision) {
      const frame = sessions.get(share.id);
      if (!frame || frame.revision !== revision) throw new Error('Review the latest message before forking.');
      const live = await ctx.api.get(share.id);
      const access = projectAccess(ctx.localId);
      if (
        !sessions.has(share.id) ||
        live.viewerMembershipId !== ctx.member ||
        access?.account !== ctx.account ||
        access.project.membershipId !== ctx.member ||
        live.sourceId !== share.sourceId
      )
        throw new Error('Access to this session changed.');
      const requestId = requests.get(revision) ?? crypto.randomUUID();
      requests.set(revision, requestId);
      await save({ ...frame, rows: frame.rows.filter((row) => row.complete) }, requestId);
    },
  };
}
