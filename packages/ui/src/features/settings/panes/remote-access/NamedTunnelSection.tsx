import { FadeLabel } from '@/components/ui/fade-label';
import { FieldMessage } from '@/components/ui/field-feedback';
import { SearchItem } from '../shared/SearchItem';
import { AddressRow } from './AddressRow';
import { OwnAddressDialog } from './OwnAddressDialog';
import { TunnelStatusRow } from './TunnelStatusRow';
import { TunnelToggle } from './TunnelToggle';
import { useNamedTunnelForm, useStartStop, type NamedTunnelSectionProps } from './use-named-tunnel';
import type { UseTunnelStatusResult } from './use-tunnel-status';

/** Without an address of your own only the button that sets one, for the end of the temporary address's row. */
export function NamedTunnelSection(props: NamedTunnelSectionProps) {
  const { tunnel, hasConfig, savedUrl } = props;
  const form = useNamedTunnelForm(props);
  const startStop = useStartStop(props, form.setSaveError);
  const dialog = <OwnAddressDialog {...props} form={form} />;
  return (
    <div data-testid="settings-remote-access-named-tunnel-section">
      {!hasConfig ? (
        dialog
      ) : (
        <>
          {savedUrl && <TunnelToggle tunnel={tunnel} testId="named-tunnel-toggle" onClick={startStop} />}
          <SearchItem words="Address change use a temporary address connector token Cloudflare">
            <AddressRow own>{dialog}</AddressRow>
            {savedUrl && <OwnAddress tunnel={tunnel} savedUrl={savedUrl} />}
          </SearchItem>
          {!form.open && <FieldMessage error={form.saveError ?? undefined} />}
        </>
      )}
    </div>
  );
}

function OwnAddress({ tunnel, savedUrl }: { tunnel: UseTunnelStatusResult; savedUrl: string }) {
  if (tunnel.running)
    return <TunnelStatusRow state={tunnel.state} url={tunnel.url ?? savedUrl} onRetryVerify={tunnel.retryVerify} />;
  const failed = tunnel.state === 'error';
  return (
    <>
      <div className="flex items-center gap-2 rounded-md border bg-card p-2.5">
        <span className="size-2 shrink-0 rounded-full bg-muted-foreground" />
        <FadeLabel className="flex-1 font-mono text-xs text-muted-foreground">{savedUrl}</FadeLabel>
        <span className="shrink-0 text-xs text-muted-foreground">{failed ? 'Stopped (error)' : 'Stopped'}</span>
      </div>
      {failed && tunnel.errorMsg && <p className="mt-2 text-xs text-fail">{tunnel.errorMsg}</p>}
    </>
  );
}
