/**
 * PermissionMenu — the Agent card's execution-scope chip (todo #234 T15).
 * What the menu *offers* is narrower:
 * `auto` is the Claude CLI's own mode, so it appears only for a provider
 * whose adapter advertises `capabilities.autoMode` (todo #325). The active
 * mode is still resolved against the whole list, so a step carrying a mode
 * its provider cannot offer reads as that mode rather than silently
 * relabelling itself. An unset mode reads as the provider's saved default,
 * which is what the run gets.
 *
 * Names and help come from the composer's list.
 */
import { Shield } from 'lucide-react';
import type { ProviderConfig } from '@qlan-ro/mainframe-types';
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
  onChange: (patch: Pick<AskAgentStep, 'permissionMode'>) => void;
  testId: string;
}

function resolveMode(value: string | undefined, saved: ProviderConfig | undefined) {
  if (value == null && !saved) return undefined;
  const requested = value ?? saved?.defaultMode;
  return PERMISSION_MODES.find(({ id }) => id === requested)?.id ?? 'default';
}

export function PermissionMenu({ adapterId, value, saved, onChange, testId }: PermissionMenuProps) {
  const adapters = useAdapters();
  const autoAllowed = resolveStepAdapter(adapters, adapterId)?.capabilities.autoMode === true;
  const offered = PERMISSION_MODES.filter(({ id }) => id !== 'auto' || autoAllowed);
  const active = resolveMode(value, saved);
  const text = active ? permissionLabel(active) : 'Permission unknown';
  const label = active ? `Permission: ${text}` : text;

  return (
    <DropdownMenu>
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
