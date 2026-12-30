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

/** A frame comes with the grant it was read under. */
type Watcher = (event: SharedStreamEvent, grant?: CloudShareDetail) => void;

const RETRY_MS = 2000;
/** The first wait. A worker that only restarted its stream answers again within it. */
const FIRST_RETRY_MS = 500;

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

function sameAccess(a: CloudShareDetail, b: CloudShareDetail) {
  return a.id === b.id && a.revision === b.revision && a.viewerMembershipId === b.viewerMembershipId;
}

/** How long to wait before each new attempt. */
function pacing() {
  let liveSince: number | undefined;
  let refusals = 0;
  let misses = 0;
  return {
    live() {
      liveSince ??= Date.now();
      refusals = 0;
      misses = 0;
    },
    refused: () => waitingRetryDelay(refusals++),
    offline: () => (misses++ ? RETRY_MS : FIRST_RETRY_MS),
    /** Undefined when the connection never delivered anything. */
    dropped() {
      const since = liveSince;
      liveSince = undefined;
      if (since === undefined) return undefined;
      // A stream that drops right after its first frame would otherwise reconnect without a pause.
      return Date.now() - since < FIRST_RETRY_MS ? FIRST_RETRY_MS : 0;
    },
  };
}

function watch(ctx: Context, share: CloudShare, receive: Watcher) {
  let stopped = false;
  const pace = pacing();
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
        pace.live();
        receive(frame, grant);
      },
      closed: (reason) => void closed(reason),
    });
  }
  async function closed(reason: CloseReason) {
    if (stopped) return;
    const wait = pace.dropped();
    if (reason !== 'lost') {
      receive(reason);
      // Only the viewer can end 'unverified', by trusting the device. The owner answers on their own time.
      if (reason.reason === 'waiting-for-owner') again(pace.refused());
      return;
    }
    if (wait !== undefined) {
      receive('connecting');
      again(wait);
      return;
    }
    if (!(await check())) return;
    receive('offline');
    again(pace.offline());
  }

  void connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    release?.();
  };
}

type View = { frame?: SharedFrame; grant?: CloudShareDetail };

export function viewer(ctx: Context, save: (frame: SharedFrame, requestId: string) => Promise<void>): FollowPort {
  const views = new Map<string, View>();
  return {
    trust: ctx.trust,
    subscribe(share, receive) {
      const view: View = {};
      views.set(share.id, view);
      const detach = watch(ctx, share, (event, grant) => {
        view.frame = isFrame(event) ? event : undefined;
        view.grant = grant;
        receive(event);
      });
      return () => {
        if (views.get(share.id) === view) views.delete(share.id);
        detach();
      };
    },
    async fork(share, revision) {
      const view = views.get(share.id);
      const { frame, grant } = view ?? {};
      if (!frame || !grant || frame.revision !== revision)
        throw new Error('Wait for the latest message before forking.');
      const allowed = await confirm(ctx, share);
      // Newer messages don't matter here. Losing the view, or reading under another grant, does.
      const open = views.get(share.id) === view && view?.frame && view.grant && sameAccess(view.grant, grant);
      if (!open || !isGrant(allowed) || !sameAccess(allowed, grant)) throw new Error('Access to this session changed.');
      const requestId = ['fork', ctx.member, share.id, revision].join(':');
      await save({ ...frame, rows: frame.rows.filter((row) => row.complete) }, requestId);
    },
  };
}
