import { FieldMessage } from '@/components/ui/field-feedback';
import { useEffect, useState, type Ref } from 'react';
import { ChevronLeft, ChevronRight, RotateCw, ExternalLink, type LucideIcon } from 'lucide-react';
import { TabTool } from '@/features/workspace-tab/TabButtons';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { usePreviewAddress } from './use-preview-address';
import { normalizePreviewUrl } from './normalize-url';
import { useHost } from '@/lib/host';
import { cn } from '@/lib/utils';
import type { WebPage } from '@qlan-ro/mainframe-types';

interface PreviewUrlBarProps {
  handle: Pick<WebPage, 'navigate' | 'goHistory' | 'onNavigate'> | null;
  /** The address to show until the webview navigates somewhere else. */
  seedUrl: string | null;
  /** Whether the bar accepts typing — the URL tab keeps it live with no webview. */
  enabled: boolean;
  /**
   * When supplied, Enter hands the normalized URL to the owner instead of
   * navigating: the owner re-drives the mount, so there is one navigation and
   * no race between an optimistic navigate and a changed `seedUrl`.
   */
  onCommitUrl?: (url: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}

export function PreviewUrlBar({ handle, seedUrl, enabled, onCommitUrl, inputRef }: PreviewUrlBarProps) {
  const host = useHost();
  const { currentUrl, navigateTo } = usePreviewAddress(handle, seedUrl);
  const [draft, setDraft] = useState(currentUrl);
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const canAct = enabled && handle !== null;
  const noHistory = handle?.goHistory ? undefined : 'This page doesn’t support it';
  const resting = !editing && !invalid && draft !== '';
  const off = canAct ? undefined : enabled ? 'No page is open yet' : 'Start the server first';

  // Keep the editable draft in sync when the current URL changes (re-seed or an
  // in-webview navigation). Overwrites an in-progress edit by design — the bar
  // always shows the live URL, matching a browser address bar.
  useEffect(() => {
    setDraft(currentUrl);
    setInvalid(false);
  }, [currentUrl]);

  function commit() {
    if (!onCommitUrl) {
      if (!navigateTo(draft)) setInvalid(true);
      return;
    }
    const normalized = normalizePreviewUrl(draft);
    if (!normalized) {
      setInvalid(true);
      return;
    }
    onCommitUrl(normalized);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      commit();
    } else if (e.key === 'Escape') {
      setDraft(currentUrl);
      setInvalid(false);
    }
  }

  function goHistory(direction: -1 | 1) {
    handle?.goHistory?.(direction).catch((error: unknown) => console.warn('[preview] history navigation', error));
  }

  function handleReload() {
    if (!currentUrl) return;
    handle?.navigate(currentUrl).catch((e: unknown) => console.warn('[preview] url-bar reload', e));
  }

  function handleOpenBrowser() {
    if (!currentUrl) return;
    host.shell.openExternal(currentUrl).catch((e: unknown) => console.warn('[preview] url-bar open-browser', e));
  }

  return (
    <>
      <PageTool
        icon={ChevronLeft}
        name="back"
        label="Back"
        off={off ?? noHistory}
        hide={invalid}
        run={() => goHistory(-1)}
      />
      <PageTool
        icon={ChevronRight}
        name="forward"
        label="Forward"
        off={off ?? noHistory}
        hide={invalid}
        run={() => goHistory(1)}
      />
      <PageTool icon={RotateCw} name="reload" label="Reload" off={off} hide={invalid} run={handleReload} />
      <InputGroup className="h-6 min-w-0 flex-1 rounded-md border-transparent bg-chrome-chip shadow-none dark:bg-chrome-chip">
        <span className="relative flex min-w-0 flex-1">
          <InputGroupInput
            ref={inputRef}
            data-testid="preview-url-input"
            aria-label="Address"
            value={draft}
            disabled={!enabled}
            spellCheck={false}
            autoComplete="off"
            placeholder="Type an address"
            aria-invalid={invalid}
            onFocus={() => setEditing(true)}
            onBlur={() => setEditing(false)}
            onChange={(e) => {
              setDraft(e.target.value);
              setInvalid(false);
            }}
            onKeyDown={handleKeyDown}
            className={cn('h-6 px-2 text-xs md:text-xs', resting && 'text-transparent!')}
          />
          {resting && <RestingAddress url={draft} />}
        </span>
        {(invalid || editing) && (
          <InputGroupAddon align="inline-end" className={invalid ? undefined : '@max-[30rem]/tab-bar:hidden'}>
            {invalid ? (
              <FieldMessage error={/\s/.test(draft.trim()) ? 'Can’t have spaces' : 'Not a web address'} />
            ) : (
              <FieldMessage help="HTTP or HTTPS" />
            )}
          </InputGroupAddon>
        )}
      </InputGroup>
      <PageTool
        icon={ExternalLink}
        name="open-browser"
        label="Open in browser"
        off={off}
        hide={invalid}
        run={handleOpenBrowser}
      />
    </>
  );
}

interface PageToolProps {
  icon: LucideIcon;
  name: string;
  label: string;
  off?: string;
  /** In a narrow bar a wrong address and its warning take the room of the buttons, which have no page to act on. */
  hide: boolean;
  run: () => void;
}

function PageTool({ icon, name, label, off, hide, run }: PageToolProps) {
  return (
    <TabTool
      icon={icon}
      label={label}
      testId={`preview-url-${name}`}
      disabledReason={off}
      className={hide ? '@max-[30rem]/tab-bar:hidden' : undefined}
      onClick={run}
    />
  );
}

/** The address while nobody types in it: the site dark, the rest grey, the scheme left out. */
function RestingAddress({ url }: { url: string }) {
  const [, site = url, rest = ''] = /^https?:\/\/([^/?#]*)(.*)$/.exec(url) ?? [];
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 truncate-fade px-2 text-xs/6 whitespace-nowrap text-muted-foreground"
    >
      <span className="text-foreground">{site}</span>
      {rest === '/' ? '' : rest}
    </span>
  );
}
