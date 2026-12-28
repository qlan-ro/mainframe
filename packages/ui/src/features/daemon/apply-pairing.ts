/**
 * applyPairing — persist a successful pairing result.
 *
 * Pairing succeeded server-side by the time this runs, so every failure here is
 * LOCAL storage (the host keyring or the saved list). It throws rather than
 * swallowing, so the dialog can surface its own `storage` phase instead of
 * reporting "Paired" over an entry that is missing or has no token.
 */
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';
import { daemonOrigin, parseRemoteUrl } from './pair-daemon';
import { loopbackCanonicalHost } from './endpoint-policy';
import { isPersonalSsh } from './personal-worker';
import type { UseDaemonRegistryResult } from './use-daemon-registry';
import type { DialogMode } from '@/features/daemon/pairing-shared';

export interface ApplyPairingArgs {
  mode: DialogMode;
  target?: DaemonMeta;
  targetUrl: string;
  /** What the person calls the worker. Empty keeps the name it has here, or names a new one after its address. */
  name: string;
  device: string;
  token: string;
  registry: Pick<UseDaemonRegistryResult, 'add' | 'retoken'>;
}

function nameFromHost(host: string) {
  return host.includes(':') || /^\d+\./.test(host) ? host : (host.split('.')[0] ?? host);
}

/** What a worker paired by this address is called while nobody names it. */
export function nameFromAddress(url: string) {
  return nameFromHost(loopbackCanonicalHost(parseRemoteUrl(url)));
}

export async function applyPairing({
  mode,
  target,
  targetUrl,
  name,
  device,
  token,
  registry,
}: ApplyPairingArgs): Promise<void> {
  if (mode === 'add') {
    const parts = parseRemoteUrl(targetUrl);
    const host = loopbackCanonicalHost(parts);
    const origin = daemonOrigin({ host, scheme: parts.scheme });
    const saved = await getHost().daemons.list();
    const known = saved.find((d) => !isPersonalSsh(d.id) && daemonOrigin(d) === origin);
    const meta: DaemonMeta = known
      ? { ...known, label: name || known.label, device }
      : {
          id: crypto.randomUUID(),
          kind: 'remote',
          label: name || nameFromHost(host),
          host,
          scheme: parts.scheme,
          device,
          paired: 'Just now',
        };
    await registry.add(meta, token);
    if (known) await registry.retoken(known.id);
    return;
  }

  if (target != null) {
    await getHost().daemons.setToken(target.id, token);
    // Swap the live token in place: the active target holds a snapshot taken
    // when it was selected, so without this the repaired daemon keeps sending
    // the revoked token until the app restarts.
    await registry.retoken(target.id);
  }
}
