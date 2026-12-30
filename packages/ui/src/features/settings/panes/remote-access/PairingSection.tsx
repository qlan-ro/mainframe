import type { ReactNode } from 'react';
import { Check, RotateCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import { SettingRow } from '../shared/SettingRow';
import { CopyButton } from './CopyButton';
import { TunnelStatusRow } from './TunnelStatusRow';
import type { usePairing } from './use-pairing';
import type { UseTunnelStatusResult } from './use-tunnel-status';

interface Props {
  tunnel: UseTunnelStatusResult;
  pairing: ReturnType<typeof usePairing>;
}

export function pairingLink(address: string | null, code: string) {
  if (!address || !URL.canParse(address) || !/^[a-z0-9]{6}$/i.test(code)) return null;
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  return 'mainframe://pair?address=' + encodeURIComponent(url.origin) + '&code=' + code;
}

function PairingBox({ address, code }: { address: string; code: string }) {
  const link = pairingLink(address, code);
  return (
    <div className="flex flex-wrap gap-3">
      {link && (
        <div className="rounded-md border bg-card p-1.5">
          <QRCodeSVG value={link} marginSize={1} size={116} title="Scan to pair with Mainframe" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 basis-64 flex-col divide-y rounded-md border bg-card">
        <div className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2">
          <span className="size-2 shrink-0 rounded-full bg-success" />
          <FadeLabel className="flex-1 font-mono text-xs">{address}</FadeLabel>
          <CopyButton text={address} testId="pairing-address-copy" />
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2">
          <span
            data-testid="pairing-code"
            className="min-w-0 flex-1 text-center font-mono text-lg font-semibold tracking-widest"
          >
            {code}
          </span>
          <CopyButton text={code} testId="pairing-code-copy" />
        </div>
      </div>
    </div>
  );
}

function Paired() {
  return (
    <span role="status" className="flex items-center gap-1">
      <Check aria-hidden className="size-3.5 text-success" />
      <span>
        <span className="text-foreground">Paired.</span> It can use Mainframe now.
      </span>
    </span>
  );
}

/** The daemon's first answer is missing, so nothing is known about the address. */
function offReason({ loading, loadFailed }: UseTunnelStatusResult) {
  if (loading) return 'Checking the tunnel…';
  return loadFailed ? 'Pairing is off because the tunnel couldn’t be loaded.' : undefined;
}

function help({ tunnel, pairing }: Props): ReactNode {
  if (pairing.paired) return <Paired />;
  const { kept, state } = tunnel;
  if (pairing.open) {
    if (kept && state !== 'ready') return 'The code shows as soon as the address can be reached.';
    if (!pairing.code && !kept) return 'Cancel closes the address again.';
    return 'Scan this with your phone’s camera or enter both.' + (kept ? '' : ' Cancel closes the address again.');
  }
  if (kept) return 'Shows the address with a new code.';
  const worker = workerInSentence(getActiveDaemon().label);
  return `Opens a temporary address for ${worker}. Only a device with the code gets in.`;
}

function Opening({ tunnel, pairing }: Props) {
  const waiting = pairing.open && !pairing.code && !tunnel.kept;
  return (
    <div role="status">
      {waiting &&
        (tunnel.state === 'unreachable' ? (
          <TunnelStatusRow state={tunnel.state} url={tunnel.url} onRetryVerify={tunnel.retryVerify} />
        ) : (
          <div className="flex items-center gap-2 rounded-md border bg-card p-2.5 text-xs text-muted-foreground">
            <RotateCw aria-hidden className="size-3 shrink-0 animate-spin" />
            Opening the address…
          </div>
        ))}
    </div>
  );
}

export function PairingSection(props: Props) {
  const { tunnel, pairing } = props;
  const { open, code, error, begin, cancel } = pairing;
  const off = offReason(tunnel);
  return (
    <div data-testid="settings-remote-access-pairing-section">
      <SettingRow label="Pair a device" keywords="generate pairing code" description={off ?? help(props)}>
        <Button
          variant="outline"
          data-testid={open ? 'pairing-cancel' : 'pairing-start'}
          error={error}
          disabledReason={off}
          busy={!open && tunnel.togglingAction === 'stop'}
          onClick={open ? cancel : begin}
        >
          {open ? 'Cancel' : 'Pair…'}
        </Button>
      </SettingRow>
      <Opening {...props} />
      {code && tunnel.url && <PairingBox address={tunnel.url} code={code} />}
    </div>
  );
}
