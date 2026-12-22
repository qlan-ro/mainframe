import { useEffect, useState } from 'react';
import { ExternalLink, LogIn, LogOut, MonitorX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { openExternal } from '@/lib/tauri/bridge';
import { beginCloudSignIn, signOutOfCloud, useCloudAccount } from './account';
import { useKnownCloud } from './known';

interface CloudMenuItemProps {
  onSignIn: () => void;
  onSignOutEverywhere: () => void;
}

export function CloudMenuItem({ onSignIn, onSignOutEverywhere }: CloudMenuItemProps) {
  const account = useCloudAccount((s) => s.account);
  const saved = useKnownCloud((s) => s.known?.profile);
  const profile = account?.profile ?? saved;
  return (
    <>
      {!account && (
        <DropdownMenuItem data-testid="cloud-sign-in" onSelect={onSignIn}>
          <LogIn />
          {saved ? 'Sign in again…' : 'Sign in to Mainframe Cloud…'}
        </DropdownMenuItem>
      )}
      {profile && (
        <DropdownMenuItem data-testid="cloud-sign-out" onSelect={() => void signOutOfCloud()}>
          <LogOut />
          <span className="shrink-0">Sign out of Mainframe Cloud</span>
          <span className="ml-auto min-w-0 truncate text-muted-foreground">{profile.name}</span>
        </DropdownMenuItem>
      )}
      {account && (
        <DropdownMenuItem data-testid="cloud-sign-out-everywhere" onSelect={onSignOutEverywhere}>
          <MonitorX />
          Sign out everywhere…
        </DropdownMenuItem>
      )}
    </>
  );
}

export function CloudSignIn({ close }: { close: () => void }) {
  const [prompt, setPrompt] = useState<{ code: string; url: string }>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let stopped = false;
    let cancel: (() => void) | undefined;
    async function connect() {
      try {
        const login = await beginCloudSignIn();
        if (stopped) return login.cancel();
        cancel = login.cancel;
        setPrompt({ code: login.code, url: login.url });
        await login.finish();
        if (!stopped) close();
      } catch (error) {
        if (!stopped) setError(error instanceof Error ? error.message : 'Couldn’t sign in. Try again.');
      }
    }
    void connect();
    return () => {
      stopped = true;
      cancel?.();
    };
  }, [close, attempt]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign in to Mainframe Cloud</DialogTitle>
          <DialogDescription>
            Sign in to join shared projects. Your local projects and personal workers stay private.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : prompt ? (
          <div className="space-y-2 text-sm">
            <p>Enter this code in your browser.</p>
            <code className="block select-all rounded-md border border-border bg-muted px-3 py-2 font-mono text-lg tracking-wide">
              {prompt.code}
            </code>
            <p className="text-muted-foreground" role="status">
              Waiting for sign-in…
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground" role="status">
            Requesting a code…
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          {error ? (
            <Button
              onClick={() => {
                setPrompt(undefined);
                setError('');
                retry((n) => n + 1);
              }}
            >
              Try again
            </Button>
          ) : (
            <Button
              disabled={!prompt}
              onClick={() => {
                if (prompt) void openExternal(prompt.url).catch(() => setError('Couldn’t open the sign-in page.'));
              }}
            >
              Open browser
              <ExternalLink />
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
