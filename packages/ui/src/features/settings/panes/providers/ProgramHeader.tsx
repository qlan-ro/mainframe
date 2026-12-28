import type { ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import type { useLocalSetup } from '@/features/provider-setup/use-local-setup';
import { ProviderLogo } from '@/features/shared/ProviderLogo';
import { providerMarkColor } from '@/features/shared/provider-avatar';
import { cn } from '@/lib/utils';
import { useSettingsStore } from '@/store/settings';
import { ProviderCliVersion } from './ProviderCliVersion';

type Tone = 'ok' | 'broken' | 'absent' | 'warning';

const DOT: Record<Tone, string> = {
  ok: 'bg-success',
  broken: 'bg-fail',
  absent: 'bg-muted-foreground',
  warning: 'bg-warning',
};
const TEXT: Record<Tone, string> = {
  ok: 'text-muted-foreground',
  broken: 'text-fail',
  absent: 'text-muted-foreground',
  warning: 'text-warning',
};

/** The last check's verdict. Sessions start exactly the path the user set, so a broken one is
 *  reported even when PATH holds a working CLI. */
function cliStatus({ installed, executableSource }: AdapterInfo): { text: string; tone: Tone } {
  if (executableSource === 'config') {
    return installed ? { text: 'Using your path', tone: 'ok' } : { text: 'Your path does not work', tone: 'broken' };
  }
  if (!installed) return { text: 'Not installed', tone: 'absent' };
  return { text: executableSource === 'fallback' ? 'Installed' : 'Found on PATH', tone: 'ok' };
}

function StatusLine({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <FadeLabel className={cn('text-meta', TEXT[tone])}>
      <span aria-hidden className={cn('mr-1.5 inline-block size-1.5 rounded-full align-middle', DOT[tone])} />
      {children}
    </FadeLabel>
  );
}

interface HeaderProps {
  adapter: AdapterInfo;
  port: number;
  local?: ReturnType<typeof useLocalSetup>;
  open: boolean;
  toggle: () => void;
  edit: () => void;
  focusEdited: () => void;
}

export function ProgramHeader({ adapter, port, local, open, toggle, edit, focusEdited }: HeaderProps) {
  const { id, name } = adapter;
  const executable = useSettingsStore((s) => s.providers[id]?.resolvedExecutable);
  const { text, tone } = cliStatus(adapter);
  const row = local?.rows.find((r) => r.provider === id);
  const signedOut = tone === 'ok' && row?.installed && row.account === 'signed-out';
  const path = executable?.valid && adapter.installed ? executable.path : undefined;
  const detail = path && executable?.version ? executable.version : text;
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <ProviderCliVersion
      port={port}
      adapterId={id}
      edit={edit}
      focusEdited={focusEdited}
      path={path}
      trailing={
        <Chevron
          aria-hidden
          className={cn(
            'size-4 shrink-0 text-muted-foreground',
            !open && 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100',
          )}
        />
      }
      header={(version) => (
        <button
          className="flex min-w-0 flex-1 items-center gap-2.5 py-2 text-left outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:focus-line-inset"
          data-testid={'settings-provider-header-' + id}
          aria-expanded={open}
          onClick={toggle}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-muted/40">
            <ProviderLogo
              muted
              adapterId={id}
              className="size-5"
              style={{ color: providerMarkColor(id) ?? undefined }}
              testId={'settings-provider-logo-' + id}
            />
          </span>
          <span className="grid min-w-0 gap-0.5">
            <FadeLabel className="text-title font-medium">{name}</FadeLabel>
            {signedOut ? (
              <StatusLine tone="warning">Needs sign-in</StatusLine>
            ) : (
              <StatusLine tone={tone}>
                {tone === 'ok' && version ? version : detail}
                {path && (
                  <>
                    {' · '}
                    <span className="font-mono">{path}</span>
                  </>
                )}
              </StatusLine>
            )}
          </span>
        </button>
      )}
    />
  );
}
