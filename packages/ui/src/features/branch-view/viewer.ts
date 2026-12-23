import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Peer } from '@qlan-ro/mainframe-client-core/api/cloud-relay';
import { waitingRetryDelay } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import type { CloudShare, CloudShareDetail, CloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { Account } from '../cloud/account';
import { projectAccess } from '../cloud/workspace';
import { isFrame, type FollowPort, type SharedFrame, type SharedStreamEvent } from '../shared-sessions/types';
import type { CloseReason, ShareTransport } from './transport';

type Context = {
  account: Account;
  api: CloudSharesApi;
  localId: string;
  member: string;
  transport: ShareTransport;
  /** Trusts a sharer's device on this one. */
  trust: (peer: Peer) => Promise<void>;
};
type Receive = (event: SharedStreamEvent) => void;

const RETRY_MS = 2000;

/** Why Cloud refuses this viewer, or undefined when it only failed to answer. */
function refusal(error: unknown): 'ended' | 'changed' | 'removed' | undefined {
  if (!(error instanceof CloudError)) return undefined;
  if (error.code === 'share_history_changed') return 'changed';
  if (error.code === 'share_not_found' || error.status === 410) return 'ended';
  return [401, 403, 404].includes(error.status) ? 'removed' : undefined;
}

/** Asks Cloud for the share again: the confirmed grant, or what to tell the viewer. */
async function confirm(ctx: Context, share: CloudShare): Promise<CloudShareDetail | SharedStreamEvent> {
  try {
    const grant = await ctx.api.get(share.id);
    const access = projectAccess(ctx.localId);
    if (access === undefined) return 'disconnected';
    if (access?.account !== ctx.account || access.project.membershipId !== ctx.member) return 'removed';
    if (grant.viewerMembershipId !== ctx.member) return 'removed';
    return grant.sourceId === share.sourceId && grant.ownerId === share.ownerId ? grant : 'ended';
  } catch (error) {
    if (ctx.account.signal.aborted) return 'removed';
    return refusal(error) ?? 'disconnected';
  }
}

function isGrant(result: CloudShareDetail | SharedStreamEvent): result is CloudShareDetail {
  return typeof result === 'object' && 'viewerMembershipId' in result;
}

function watch(ctx: Context, share: CloudShare, receive: Receive) {
  let stopped = false;
  let live = false;
  let waits = 0;
  let release: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout>;

  async function check() {
    const result = await confirm(ctx, share);
    if (stopped) return undefined;
    if (isGrant(result)) return result;
    receive(result);
    if (result === 'disconnected') again();
    return undefined;
  }
  function again(ms = RETRY_MS) {
    retry = setTimeout(() => void connect(), ms);
  }
  async function connect() {
    const grant = await check();
    if (!grant) return;
    release = ctx.transport.open(grant, {
      frame(frame) {
        if (stopped) return;
        live = true;
        waits = 0;
        receive(frame);
      },
      closed: (reason) => void closed(reason),
    });
  }
  async function closed(reason: CloseReason) {
    if (stopped) return;
    if (reason !== 'lost') {
      live = false;
      receive(reason);
      // Only the viewer can end 'unverified', by trusting the device. The owner answers on their own time.
      if (reason.reason === 'waiting-for-owner') again(waitingRetryDelay(waits++));
      return;
    }
    if (live) receive('connecting');
    live = false;
    if (!(await check())) return;
    receive('offline');
    again();
  }

  void connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    release?.();
  };
}

export function viewer(ctx: Context, save: (frame: SharedFrame, requestId: string) => Promise<void>): FollowPort {
  const sessions = new Map<string, SharedFrame>();
  return {
    trust: ctx.trust,
    subscribe(share, receive) {
      const detach = watch(ctx, share, (event) => {
        if (!isFrame(event)) sessions.delete(share.id);
        else if (sessions.get(share.id)?.revision !== event.revision) sessions.set(share.id, event);
        receive(event);
      });
      return () => {
        sessions.delete(share.id);
        detach();
      };
    },
    async fork(share, revision) {
      const frame = sessions.get(share.id);
      if (!frame || frame.revision !== revision) throw new Error('Wait for the latest message before forking.');
      const allowed = isGrant(await confirm(ctx, share));
      if (!allowed || sessions.get(share.id) !== frame) throw new Error('Access to this session changed.');
      const requestId = ['fork', ctx.member, share.id, revision].join(':');
      await save({ ...frame, rows: frame.rows.filter((row) => row.complete) }, requestId);
    },
  };
}
