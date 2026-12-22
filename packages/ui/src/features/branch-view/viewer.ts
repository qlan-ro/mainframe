import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { KeyChanged } from '../cloud/relay-device';
import type { CloudShareDetail, CloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { Account } from '../cloud/account';
import { projectAccess } from '../cloud/workspace';
import type { SharedSessionPort, SharedStreamEvent } from '../shared-sessions';
import { follow } from './connection';
import type { Frame } from './frames';
import { ApiRequestError, apiBase, request } from '@/lib/api/http';

type Context = { account: Account; api: CloudSharesApi; localId: string; member: string; port: number };

function subscribe(ctx: Context, share: CloudShareDetail, receive: (data: SharedStreamEvent) => void) {
  const { account, api, member, localId } = ctx;
  let stopped = false;
  let release: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout>;
  function failed(error?: unknown) {
    if (stopped) return;
    if (error instanceof KeyChanged) return receive('key-changed');
    if (account.signal.aborted) return receive('revoked');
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
      release = follow(account, grant, receive, failed);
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
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let detach: (() => void) | undefined;
  const workerUrl = `${apiBase(ctx.port)}/api/projects/${encodeURIComponent(ctx.localId)}/shared-views/${encodeURIComponent(share.sourceId)}`;
  async function refresh() {
    try {
      const latest = await ctx.api.get(share.id);
      if (stopped) return;
      if (
        latest.ownerId !== ctx.member ||
        latest.sourceId !== share.sourceId ||
        projectAccess(ctx.localId)?.account !== ctx.account
      )
        return receive('revoked');
      const frame = await request<Frame>('GET', workerUrl);
      if (!stopped) receive(frame);
    } catch (error) {
      if (stopped) return;
      if (error instanceof CloudError && [401, 403, 404, 410].includes(error.status)) return receive('revoked');
      if (error instanceof ApiRequestError && error.status === 404) {
        detach = subscribe(ctx, share, receive);
        return;
      }
      receive('offline');
    }
    if (!stopped) timer = setTimeout(() => void refresh(), 1500);
  }
  void refresh();
  return () => {
    stopped = true;
    clearTimeout(timer);
    detach?.();
  };
}

export function viewer(
  ctx: Context,
  save: (frame: Frame, requestId: string) => Promise<void>,
): Pick<SharedSessionPort, 'subscribe' | 'fork'> {
  const sessions = new Map<string, Frame>();
  return {
    subscribe(share, receive) {
      const watch = ctx.member === share.ownerId ? observeOwn : subscribe;
      const detach = watch(ctx, share, (data) => {
        if (typeof data === 'string') sessions.delete(share.id);
        else if (sessions.get(share.id)?.revision !== data.revision) sessions.set(share.id, data);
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
        sessions.get(share.id) !== frame ||
        live.ownerId !== share.ownerId ||
        live.viewerMembershipId !== ctx.member ||
        access?.account !== ctx.account ||
        access.project.membershipId !== ctx.member ||
        live.sourceId !== share.sourceId
      )
        throw new Error('Access to this session changed.');
      const requestId = ['fork', ctx.member, share.id, revision].join(':');
      await save({ ...frame, rows: frame.rows.filter((row) => row.complete) }, requestId);
    },
  };
}
