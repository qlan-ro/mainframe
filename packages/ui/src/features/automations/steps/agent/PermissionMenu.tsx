/**
 * PermissionMenu — the Agent card's execution-scope chip (todo #234 T15).
 * It shows the mode the run gets. An unset mode is the provider's saved
 * default. `auto` is the Claude CLI's own mode, so the menu offers it only for
 * a provider whose adapter advertises `capabilities.autoMode` (todo #325), and
 * a stored or saved `auto` reads as Interactive on any other, as the daemon
 * runs it. The stored step stays as it is until the person picks.
 *
 * Names and help come from the composer's list.
 */
import { Shield } from 'lucide-react';
import type { AdapterInfo, ProviderConfig } from '@qlan-ro/mainframe-types';
import { PERMISSION_MODES, permissionLabel } from '@/features/chat/composer/config-toolbar/permission-modes';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Hint } from '@/components/ui/hint';
import { useAdapters } from '@/store/adapters';
import type { AskAgentStep } from '../../contract';
import { ChipButton } from './ChipButton';
import { resolveStepAdapter } from './resolve-step-adapter';

export interface PermissionMenuProps {
  /** The step's provider — which modes it can offer. Unset resolves the same way the model chip does. */
  adapterId: string | undefined;
  /** `AskAgentStep.permissionMode` is a bare wire `string`; a set value off the mode list falls back to the first. */
  value: string | undefined;
  /** The provider's saved defaults; undefined while they are unknown. */
  saved: ProviderConfig | undefined;
  onOpen: () => void;
  onChange: (patch: Pick<AskAgentStep, 'permissionMode'>) => void;
  testId: string;
}

/** The mode a run gets; undefined while the provider or its saved default is unknown. */
function runMode(adapter: AdapterInfo | undefined, value: string | undefined, saved: ProviderConfig | undefined) {
  if (value == null && !saved) return undefined;
  const requested = value ?? saved?.defaultMode;
  const mode = PERMISSION_MODES.find(({ id }) => id === requested)?.id ?? 'default';
  if (mode !== 'auto' || adapter?.capabilities.autoMode === true) return mode;
  return adapter && 'default';
}

export function PermissionMenu({ adapterId, value, saved, onOpen, onChange, testId }: PermissionMenuProps) {
  const adapter = resolveStepAdapter(useAdapters(), adapterId);
  const offered = PERMISSION_MODES.filter(({ id }) => id !== 'auto' || adapter?.capabilities.autoMode === true);
  const active = runMode(adapter, value, saved);
  const text = active ? permissionLabel(active) : 'Permission unknown';
  const label = active ? `Permission: ${text}` : text;

  return (
    <DropdownMenu onOpenChange={(open) => open && onOpen()}>
      {/* Hint WRAPS the trigger — inside it, TooltipTrigger's asChild would
          swallow the menu's own ref and onClick. */}
      <Hint label={label}>
        <DropdownMenuTrigger asChild>
          <ChipButton
            icon={Shield}
            label={label}
            testId={`${testId}-permission`}
            destructive={active === 'yolo'}
            caution={active === 'auto'}
          >
            {text}
          </ChipButton>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent data-testid={`${testId}-permission-menu`} align="start" sideOffset={6} className="min-w-44">
        {offered.map((mode) => (
          <DropdownMenuItem
            key={mode.id}
            data-testid={`${testId}-permission-option-${mode.id}`}
            onSelect={() => onChange({ permissionMode: mode.id })}
            className={mode.id === active ? 'bg-chrome-selected font-medium' : ''}
          >
            <div className="flex flex-col">
              <span>{mode.label}</span>
              <span className="text-xs text-muted-foreground">{mode.description}</span>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
