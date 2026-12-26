import { FadeLabel } from '@/components/ui/fade-label';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Dialog, DialogContent, DialogTrigger, DialogTitle } from '@/components/ui/dialog';
import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { requestConfirm } from '@/lib/confirm-bridge';
import { SettingRow } from '../shared/SettingRow';
import { TunnelStatusRow } from './TunnelStatusRow';
import { TunnelToggle } from './TunnelToggle';
import type { UseTunnelStatusResult } from './use-tunnel-status';

function notSavedMessage(what: string, saveError: string | undefined): string {
  return saveError ? `${what}: ${saveError}` : `${what}.`;
}

interface NamedTunnelSectionProps {
  tunnel: UseTunnelStatusResult;
  hasConfig: boolean;
  savedUrl: string | null;
  onConfigSaved: (url: string) => void;
  onConfigCleared: () => void;
  /** Read the saved configuration back from the daemon after an uncertain clear. */
  onConfigReload: () => Promise<void>;
}

export function NamedTunnelSection({
  tunnel,
  hasConfig,
  savedUrl,
  onConfigSaved,
  onConfigCleared,
  onConfigReload,
}: NamedTunnelSectionProps): React.ReactElement {
  const [token, setToken] = useState('');
  const [url, setUrl] = useState(savedUrl ?? '');
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (savedUrl) setUrl(savedUrl);
  }, [savedUrl]);

  const handleSaveAndStart = useCallback(async () => {
    if (!token.trim() || !url.trim()) return;
    setSaveError(null);
    const result = await tunnel.start({ token: token.trim(), url: url.trim() });
    if (!result.ok) {
      setSaveError(result.error);
      return;
    }
    // Running is not saved: keep the form, token included, so Save and start
    // can be pressed again.
    if (!result.saved) {
      setSaveError(notSavedMessage('The tunnel is running, but its configuration wasn’t saved', result.saveError));
      return;
    }
    onConfigSaved(url.trim());
    setToken('');
  }, [token, url, tunnel, onConfigSaved]);

  const handleClear = useCallback(
    async (anchor: HTMLElement) => {
      const confirmed = await requestConfirm({
        anchor,
        title: 'Clear the tunnel configuration?',
        name: savedUrl ?? undefined,
        body: 'The tunnel stops and its saved token is deleted. To use it again you need the token from Cloudflare.',
        confirmLabel: 'Clear configuration',
        destructive: true,
        testid: 'named-tunnel-clear-confirm',
      });
      if (!confirmed) return;
      setSaveError(null);
      const result = await tunnel.stop({ clearConfig: true });
      // Only a clear the daemon saved removes the configuration. After any
      // other outcome, show what the daemon actually kept, read back from it.
      if (!result.ok || !result.saved) {
        setSaveError(
          result.ok
            ? notSavedMessage('The tunnel stopped, but its configuration wasn’t cleared', result.saveError)
            : result.error,
        );
        await onConfigReload();
        return;
      }
      onConfigCleared();
      setUrl('');
    },
    [tunnel, savedUrl, onConfigCleared, onConfigReload],
  );

  const handleStartStop = useCallback(async () => {
    setSaveError(null);
    if (tunnel.running) {
      const result = await tunnel.stop();
      if (result.ok && !result.saved) {
        setSaveError(notSavedMessage('Stopped, but it will start again when the daemon restarts', result.saveError));
      }
    } else if (savedUrl) {
      const result = await tunnel.start();
      if (result.ok && !result.saved) {
        setSaveError(notSavedMessage('Started, but it won’t start again when the daemon restarts', result.saveError));
      }
    }
  }, [tunnel, savedUrl]);

  return (
    <div data-testid="settings-remote-access-named-tunnel-section">
      {hasConfig && savedUrl ? (
        <NamedTunnelConfigured
          tunnel={tunnel}
          savedUrl={savedUrl}
          saveError={saveError}
          onStartStop={handleStartStop}
          onClear={handleClear}
        />
      ) : (
        <>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline" data-testid="named-tunnel-open">
                Use your own address…
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogTitle>Use your own address</DialogTitle>
              <NamedTunnelSetup
                token={token}
                url={url}
                saveError={saveError}
                togglingStart={tunnel.togglingAction === 'start'}
                onTokenChange={setToken}
                onUrlChange={setUrl}
                onSave={handleSaveAndStart}
              />
            </DialogContent>
          </Dialog>
          {saveError && !token && <FieldMessage error={saveError} />}
        </>
      )}
    </div>
  );
}

function NamedTunnelConfigured({
  tunnel,
  savedUrl,
  saveError,
  onStartStop,
  onClear,
}: {
  tunnel: UseTunnelStatusResult;
  savedUrl: string;
  saveError: string | null;
  onStartStop: () => void;
  onClear: (anchor: HTMLElement) => void;
}): React.ReactElement {
  return (
    <>
      <TunnelToggle tunnel={tunnel} testId="named-tunnel-toggle" onClick={onStartStop} />
      <SettingRow label="Address" description="Keeps its address each time it starts.">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            data-testid="named-tunnel-clear-config"
            onClick={(event) => onClear(event.currentTarget)}
            busy={tunnel.togglingAction === 'stop'}
            className="text-muted-foreground"
          >
            Use a temporary address…
          </Button>
        </div>
      </SettingRow>
      {tunnel.state === 'idle' || tunnel.state === 'error' ? (
        <div className="flex items-center gap-2 p-2.5 bg-card border border-border rounded-md">
          <span className="size-2 rounded-full bg-muted-foreground shrink-0" />
          <FadeLabel className="font-mono text-xs text-muted-foreground flex-1">{savedUrl}</FadeLabel>
          <span className="text-xs text-muted-foreground shrink-0">
            {tunnel.state === 'error' ? 'Stopped (error)' : 'Stopped'}
          </span>
        </div>
      ) : (
        <TunnelStatusRow state={tunnel.state} url={tunnel.url ?? savedUrl} onRetryVerify={tunnel.retryVerify} />
      )}
      {tunnel.state === 'error' && tunnel.errorMsg && <p className="mt-2 text-xs text-fail">{tunnel.errorMsg}</p>}
      <FieldMessage error={saveError ?? undefined} />
    </>
  );
}

function NamedTunnelSetup({
  token,
  url,
  saveError,
  togglingStart,
  onTokenChange,
  onUrlChange,
  onSave,
}: {
  token: string;
  url: string;
  saveError: string | null;
  togglingStart: boolean;
  onTokenChange: (v: string) => void;
  onUrlChange: (v: string) => void;
  onSave: () => void;
}): React.ReactElement {
  return (
    <>
      <SettingRow
        label="Address"
        description="Keeps its address each time it starts. It needs a connector token from Cloudflare."
      />
      <div className="flex flex-col gap-3 pb-1">
        <div className="grid gap-2">
          <Label htmlFor="named-tunnel-token">Connector token</Label>
          <Input
            id="named-tunnel-token"
            data-testid="named-tunnel-token-input"
            type="password"
            value={token}
            onChange={(e) => onTokenChange(e.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="named-tunnel-url">Address</Label>
          <Input
            id="named-tunnel-url"
            data-testid="named-tunnel-url-input"
            type="text"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="https://mainframe.example.com"
            help="The https:// address you gave this tunnel at Cloudflare."
          />
        </div>
        <FieldMessage error={saveError ?? undefined} />
        <Button
          size="sm"
          className="self-start"
          data-testid="named-tunnel-save"
          onClick={onSave}
          busy={togglingStart}
          disabledReason={!url.trim() ? 'Enter the address first' : !token.trim() ? 'Paste the token first' : undefined}
        >
          Save and start
        </Button>
      </div>
    </>
  );
}
