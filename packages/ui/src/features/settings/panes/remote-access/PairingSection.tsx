import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { generatePairingCode, getDevices } from '@/lib/api/remote-access';
import { Button } from '@/components/ui/button';
import { SettingRow } from '../shared/SettingRow';
import { CopyButton } from './CopyButton';

interface Props {
  port: number;
  address: string | null;
  offReason: string | null;
  onPaired: () => void;
}

interface Pairing {
  code: string;
  expires: number;
  known: Set<string>;
}

export function pairingLink(address: string | null, code: string) {
  if (!address || !URL.canParse(address) || !/^[a-z0-9]{6}$/i.test(code)) return null;
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  return 'mainframe://pair?address=' + encodeURIComponent(url.origin) + '&code=' + code;
}

function usePairing(port: number, onPaired: () => void) {
  const [active, setActive] = useState<Pairing>();
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [paired, setPaired] = useState(false);
  usePairingCheck({ port, active, setRemaining, setActive, setPaired, onPaired });
  async function generate() {
    setBusy(true);
    setError(false);
    setPaired(false);
    setActive(undefined);
    try {
      const devices = await getDevices(port);
      const expires = Date.now() + 300000;
      const result = await generatePairingCode(port);
      const left = Math.ceil((expires - Date.now()) / 1000);
      if (left <= 0) {
        setError(true);
        return;
      }
      setRemaining(left);
      setActive({ code: result.pairingCode, expires, known: new Set(devices.map((d) => d.deviceId)) });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return { active, remaining, busy, error, paired, generate };
}

function usePairingCheck({
  port,
  active,
  setRemaining,
  setActive,
  setPaired,
  onPaired,
}: Pick<Props, 'port' | 'onPaired'> & {
  active: Pairing | undefined;
  setRemaining: (seconds: number) => void;
  setActive: (value: undefined) => void;
  setPaired: (value: boolean) => void;
}) {
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let checking = false;
    const timer = setInterval(() => {
      const left = Math.ceil((active.expires - Date.now()) / 1000);
      if (left <= 0) {
        setActive(undefined);
        return;
      }
      setRemaining(left);
      if (checking || left % 2 !== 0) return;
      checking = true;
      void getDevices(port)
        .then((devices) => {
          if (cancelled || !devices.some((d) => !active.known.has(d.deviceId))) return;
          setActive(undefined);
          setPaired(true);
          onPaired();
        })
        .catch(() => undefined)
        .finally(() => {
          checking = false;
        });
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, port, onPaired, setRemaining, setActive, setPaired]);
}

export function PairingSection({ port, address, offReason, onPaired }: Props) {
  const { active, remaining, busy, error, paired, generate } = usePairing(port, onPaired);
  const link = active && pairingLink(address, active.code);
  return (
    <div data-testid="settings-remote-access-pairing-section">
      <SettingRow
        label="Pair a device"
        description={
          offReason ??
          (paired ? <span role="status">Paired</span> : 'Scan the QR code or enter the address and code on your phone.')
        }
      >
        <Button
          variant="outline"
          data-testid={active ? 'pairing-regenerate-code' : 'pairing-generate-code'}
          busy={busy}
          disabled={!!offReason}
          onClick={generate}
        >
          {active ? 'Generate new' : 'Generate pairing code'}
        </Button>
      </SettingRow>
      {error && (
        <p role="alert" className="text-meta text-fail">
          Could not generate a pairing code. Try again.
        </p>
      )}
      {active && !offReason && (
        <div className="flex flex-wrap items-center gap-4">
          {link && <QRCodeSVG value={link} marginSize={4} size={160} title="Scan to pair with Mainframe" />}
          <div className="min-w-0 flex-1">
            <p className="break-all text-body">{address}</p>
            <div className="flex items-center gap-2">
              <strong className="text-xl font-mono tracking-widest">{active.code}</strong>
              <CopyButton text={active.code} testId="pairing-code-copy" />
            </div>
            <p className="text-meta text-muted-foreground">
              Expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
