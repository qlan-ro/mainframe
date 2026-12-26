import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { generatePairingCode, pairingComplete } from '@/lib/api/remote-access';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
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
    try {
      const expires = Date.now() + 300000;
      const result = await generatePairingCode(port);
      const left = Math.ceil((expires - Date.now()) / 1000);
      if (left <= 0) {
        setActive(undefined);
        setError(true);
        return;
      }
      setRemaining(left);
      setActive({ code: result.pairingCode, expires });
    } catch {
      setActive(undefined);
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
      void pairingComplete(port, active.code)
        .then((complete) => {
          if (cancelled || !complete) return;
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

function PairingText({ label, text, testId, strong }: { label: string; text: string; testId: string; strong?: true }) {
  return (
    <>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-2 font-mono text-xs">
        <FadeLabel className={cn('flex-1', strong && 'text-sm font-semibold tracking-widest')}>{text}</FadeLabel>
        <CopyButton text={text} testId={testId} />
      </dd>
    </>
  );
}

function PairingBox({ address, pairing }: { address: string | null; pairing: ReturnType<typeof usePairing> }) {
  const { active, remaining, busy, generate } = pairing;
  if (!active) return null;
  const link = pairingLink(address, active.code);
  return (
    <div className="flex flex-wrap gap-4 rounded-md border bg-card p-3">
      {link && <QRCodeSVG value={link} marginSize={1} size={128} title="Scan to pair with Mainframe" />}
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
        {link && <p className="text-xs text-muted-foreground">No camera? Enter these on the device.</p>}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4">
          {address && <PairingText label="Address" text={address} testId="pairing-address-copy" />}
          <PairingText label="Code" text={active.code} testId="pairing-code-copy" strong />
        </dl>
        <div className="mt-auto flex items-center justify-between gap-2 text-xs text-muted-foreground">
          Expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
          <Button
            variant="link"
            size="sm"
            className="px-0"
            data-testid="pairing-regenerate-code"
            busy={busy}
            onClick={generate}
          >
            Generate new
          </Button>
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

export function PairingSection({ port, address, offReason, onPaired }: Props) {
  const pairing = usePairing(port, onPaired);
  const { active, busy, error, paired, generate } = pairing;
  const help = active
    ? 'Scan this with your phone’s camera. Mainframe opens there and asks to pair.'
    : 'Generate a code and scan it with your phone.';
  return (
    <div data-testid="settings-remote-access-pairing-section">
      <SettingRow
        label="Pair a device"
        keywords="generate pairing code"
        description={offReason ?? (paired ? <Paired /> : help)}
      >
        {(!active || offReason) && (
          <Button
            variant="outline"
            data-testid="pairing-generate-code"
            busy={busy}
            error={error ? 'Couldn’t make a pairing code' : undefined}
            disabledReason={offReason ?? undefined}
            onClick={generate}
          >
            {paired ? 'Pair another' : 'Generate pairing code'}
          </Button>
        )}
      </SettingRow>
      {!offReason && <PairingBox address={address} pairing={pairing} />}
    </div>
  );
}
