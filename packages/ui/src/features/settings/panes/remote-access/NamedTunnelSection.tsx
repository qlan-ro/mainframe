import { SearchItem } from '../shared/SearchItem';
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

function useNamedTunnelForm({ tunnel, savedUrl, onConfigSaved }: NamedTunnelSectionProps) {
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

  return { token, url, saveError, setSaveError, setUrl, setToken, handleSaveAndStart };
}

function useClear(
  { tunnel, savedUrl, onConfigCleared, onConfigReload }: NamedTunnelSectionProps,
  { setSaveError, setUrl }: ReturnType<typeof useNamedTunnelForm>,
) {
  return useCallback(
    async (anchor: HTMLElement) => {
      await requestConfirm({
        anchor,
        title: 'Clear the tunnel configuration?',
        name: savedUrl ?? undefined,
        body: 'The tunnel stops and its saved token is deleted. To use it again you need the token from Cloudflare.',
        confirmLabel: 'Clear configuration',
        destructive: true,
        testid: 'named-tunnel-clear-confirm',
        pendingLabel: 'Clearing…',
        action: async () => {
          setSaveError(null);
          const result = await tunnel.stop({ clearConfig: true });
          if (!result.ok || !result.saved) {
            await onConfigReload();
            throw new Error(
              result.ok
                ? notSavedMessage('The tunnel stopped, but its configuration wasn’t cleared', result.saveError)
                : result.error,
            );
          }
          onConfigCleared();
          setUrl('');
        },
      });
    },
    [tunnel, savedUrl, onConfigCleared, onConfigReload, setSaveError, setUrl],
  );
}

function useStartStop({ tunnel, savedUrl }: NamedTunnelSectionProps, setSaveError: (error: string | null) => void) {
  return useCallback(async () => {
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
  }, [tunnel, savedUrl, setSaveError]);
}

export function NamedTunnelSection(props: NamedTunnelSectionProps) {
  const { tunnel, hasConfig, savedUrl } = props;
  const form = useNamedTunnelForm(props);
  const { token, url, saveError, setToken, setUrl, handleSaveAndStart } = form;
  const handleClear = useClear(props, form);
  const handleStartStop = useStartStop(props, form.setSaveError);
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
          <SearchItem words="Use your own address connector token Cloudflare">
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
                  onTokenChange={(value) => {
                    form.setSaveError(null);
                    setToken(value);
                  }}
                  onUrlChange={(value) => {
                    form.setSaveError(null);
                    setUrl(value);
                  }}
                  onSave={handleSaveAndStart}
                />
              </DialogContent>
            </Dialog>
          </SearchItem>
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
      <SearchItem words="Address use a temporary address">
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
      </SearchItem>
      <FieldMessage error={saveError ?? undefined} />
    </>
  );
}

interface TunnelSetupProps {
  token: string;
  url: string;
  saveError: string | null;
  togglingStart: boolean;
  onTokenChange: (v: string) => void;
  onUrlChange: (v: string) => void;
  onSave: () => void;
}

function NamedTunnelSetup(props: TunnelSetupProps) {
  const { token, url, saveError, togglingStart, onTokenChange, onUrlChange, onSave } = props;
  return (
    <>
      <SettingRow label="Address" description="Keeps its address each time it starts." />
      <div className="flex flex-col gap-3 pb-1">
        <div className="grid gap-2">
          <Label htmlFor="named-tunnel-token">Connector token</Label>
          <Input
            id="named-tunnel-token"
            data-testid="named-tunnel-token-input"
            type="password"
            help="Paste the connector token from Cloudflare."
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
            help={saveError ? undefined : 'Use the https:// address you set up at Cloudflare.'}
          />
        </div>
        <Button
          error={saveError ?? undefined}
          size="sm"
          className="order-last self-start"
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
