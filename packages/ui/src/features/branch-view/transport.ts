import { createCloudSignalsApi } from '@qlan-ro/mainframe-client-core/api/cloud-signals';
import type { CloudShareDetail } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { Account } from '../cloud/account';
import type { SharedFrame } from '../shared-sessions';
import { follow } from './connection';

/** `lost` can be retried. `key-changed` can't: the sharer's device is no longer the one the viewer trusted. */
export type CloseReason = 'lost' | 'key-changed';

export interface ShareReceiver {
  /** The whole visible conversation, each time it changes. */
  frame: (frame: SharedFrame) => void;
  /** The connection is over. Ignored once the caller has released it. */
  closed: (reason: CloseReason) => void;
}

/** Carries one shared session from the sharer's worker to this viewer. Access and retries stay with the caller. */
export interface ShareTransport {
  /** Opens a connection for a share Cloud has just confirmed, and returns its release. */
  open: (share: CloudShareDetail, receiver: ShareReceiver) => () => void;
}

export function shareTransport(account: Account): ShareTransport {
  return {
    open(share, receiver) {
      const signals = createCloudSignalsApi(account.transport, share.projectId, share.id);
      return follow(signals, share.viewerMembershipId, receiver.frame, () => receiver.closed('lost'));
    },
  };
}
