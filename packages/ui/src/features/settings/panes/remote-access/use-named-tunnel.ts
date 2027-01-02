import { useCallback, useState } from 'react';
import { requestConfirm } from '@/lib/confirm-bridge';
import type { UseTunnelStatusResult } from './use-tunnel-status';

function notSavedMessage(what: string, saveError: string | undefined): string {
  return saveError ? `${what}: ${saveError}` : `${what}.`;
}

export interface NamedTunnelSectionProps {
  tunnel: UseTunnelStatusResult;
  hasConfig: boolean;
  savedUrl: string | null;
  onConfigSaved: (url: string) => void;
  onConfigCleared: () => void;
  /** Read the saved configuration back from the daemon after an uncertain clear. */
  onConfigReload: () => Promise<void>;
}

export function useNamedTunnelForm({ tunnel, savedUrl, onConfigSaved }: NamedTunnelSectionProps) {
  const [token, setToken] = useState('');
  const [url, setUrl] = useState(savedUrl ?? '');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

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
    setOpen(false);
  }, [token, url, tunnel, onConfigSaved]);

  return { token, url, saveError, open, setOpen, setSaveError, setUrl, setToken, handleSaveAndStart };
}

export function useClear(
  { tunnel, savedUrl, onConfigCleared, onConfigReload }: NamedTunnelSectionProps,
  { setSaveError, setUrl, setOpen }: ReturnType<typeof useNamedTunnelForm>,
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
          setOpen(false);
        },
      });
    },
    [tunnel, savedUrl, onConfigCleared, onConfigReload, setSaveError, setUrl, setOpen],
  );
}

/** Switches either kind of address on and off, and says what went wrong with that. */
export function useStartStop(tunnel: UseTunnelStatusResult, setSaveError: (error: string | null) => void) {
  return useCallback(async () => {
    setSaveError(null);
    if (tunnel.kept) {
      const result = await tunnel.stop();
      if (!result.ok) {
        setSaveError('Couldn’t confirm the stop: ' + result.error);
      } else if (!result.saved) {
        setSaveError(notSavedMessage('Stopped, but it will start again when the worker restarts', result.saveError));
      }
    } else {
      const result = await tunnel.start();
      if (result.ok && !result.saved) {
        setSaveError(notSavedMessage('Started, but it won’t start again when the worker restarts', result.saveError));
      }
    }
  }, [tunnel, setSaveError]);
}
