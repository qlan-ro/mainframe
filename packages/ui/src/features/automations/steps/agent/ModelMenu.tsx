/**
 * ModelMenu — the Agent card's model chip (todo #234 T15), fed by the live
 * `useAdapters()` catalog (kept fresh by `adapter.models.updated`, the same
 * source the composer's `ProviderModelSelect` reads).
 *
 * One menu grouped by provider, rather than a provider select plus a model
 * select: a pick always names its provider, so `adapterId` and `model` can't
 * drift apart, and the toolbar spends one chip instead of two. The pick also
 * turns Auto into Interactive for a provider without it, as a chat's provider
 * switch does.
 */
import { useState } from 'react';
import { Bot } from 'lucide-react';
import type { AdapterInfo, AdapterModel, ProviderConfig } from '@qlan-ro/mainframe-types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { resolveModel } from '@/lib/cli-model';
import { matchCatalogModel } from '@/lib/model-catalog';
import { useAdapters } from '@/store/adapters';
import type { AskAgentStep } from '../../contract';
import { matchesQuery, MenuListSearch, SEARCH_ABOVE } from '../../parts/MenuListSearch';
import { ChipButton } from './ChipButton';
import { resolveStepAdapter } from './resolve-step-adapter';

export interface ModelMenuProps {
  adapterId: string | undefined;
  model: string | undefined;
  permissionMode: string | undefined;
  /** The provider's saved defaults; undefined while they are unknown. */
  saved: ProviderConfig | undefined;
  onOpen: () => void;
  onChange: (patch: Pick<AskAgentStep, 'adapterId' | 'model' | 'permissionMode'>) => void;
  testId: string;
}

const UNKNOWN_MODEL: AdapterModel = { id: '', label: 'Model unknown' };

/** The model a run gets. 'default' names none, so the provider chooses. */
function runModel({ models }: AdapterInfo, model: string | undefined, saved: ProviderConfig | undefined) {
  const requested = model || saved?.defaultModel;
  if (requested && requested !== 'default') {
    const match = matchCatalogModel(models, requested);
    return match && !match.contextVariant ? match.model : resolveModel({ models }, requested);
  }
  if (!requested && !saved && models.length > 0) return UNKNOWN_MODEL;
  return models.find((m) => m.isDefault) ?? models[0];
}

/** Auto is not a mode every provider has; the other modes are. */
function pickModel(adapter: AdapterInfo, model: string, permissionMode: string | undefined) {
  const losesAuto = permissionMode === 'auto' && adapter.capabilities.autoMode !== true;
  return { adapterId: adapter.id, model, ...(losesAuto && { permissionMode: 'default' }) };
}

export function ModelMenu({ adapterId, model, permissionMode, saved, onOpen, onChange, testId }: ModelMenuProps) {
  const adapters = useAdapters();
  const [query, setQuery] = useState('');
  const activeAdapter = resolveStepAdapter(adapters, adapterId);
  const activeModel = activeAdapter ? runModel(activeAdapter, model, saved) : UNKNOWN_MODEL;

  // A disabled button swallows pointer events, so the hint wraps the chip rather than triggering on it.
  if (adapters.length === 0 || !activeModel) {
    return (
      <Hint label="No agent providers installed">
        <span className="inline-flex shrink-0">
          <ChipButton icon={Bot} label="No agent providers installed" testId={`${testId}-model`} disabled>
            No agents
          </ChipButton>
        </span>
      </Hint>
    );
  }

  const all = adapters.flatMap((a) => a.models);
  const found = adapters
    .map((a) => ({ ...a, models: a.models.filter((m) => matchesQuery(query, m.label, a.name)) }))
    .filter((a) => a.models.length > 0 || !query.trim());
  const label = activeAdapter ? `Model: ${activeAdapter.name} · ${activeModel.label}` : activeModel.label;

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        setQuery('');
        if (open) onOpen();
      }}
    >
      {/* Hint WRAPS the trigger — inside it, TooltipTrigger's asChild would
          swallow the menu's own ref and onClick. */}
      <Hint label={label}>
        <DropdownMenuTrigger asChild>
          <ChipButton icon={Bot} label={label} testId={`${testId}-model`} chevron className="min-w-0 shrink">
            <FadeLabel>{activeModel.label}</FadeLabel>
          </ChipButton>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent
        data-testid={`${testId}-model-menu`}
        align="start"
        sideOffset={6}
        collisionPadding={8}
        className="max-h-[min(320px,var(--radix-dropdown-menu-content-available-height))] w-44 min-w-0 max-w-[calc(100dvw-1rem)]"
      >
        {all.length > SEARCH_ABOVE && (
          <MenuListSearch
            query={query}
            onQuery={setQuery}
            label="Search models"
            empty={found.length === 0}
            testId={`${testId}-model-search`}
          />
        )}
        {found.map((a) => (
          <div key={a.id}>
            <DropdownMenuLabel>{a.name}</DropdownMenuLabel>
            {a.models.map((m) => (
              <DropdownMenuItem
                key={m.id}
                data-testid={`${testId}-model-option-${a.id}-${m.id}`}
                onSelect={() => onChange(pickModel(a, m.id, permissionMode))}
                className={
                  a.id === activeAdapter?.id && m.id === activeModel.id ? 'bg-chrome-selected font-medium' : ''
                }
              >
                <FadeLabel>{m.label}</FadeLabel>
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
