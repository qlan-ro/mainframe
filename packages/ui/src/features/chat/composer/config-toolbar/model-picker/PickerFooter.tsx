'use client';

/**
 * The menu's footer: the options the provider's models offer (Fast, Ultracode, Adaptive), off for
 * a model that lacks one, then the permission mode as a chip that opens its slider above.
 */
import type { ReactNode } from 'react';
import { Brain, ChevronUp, ShieldCheck, Workflow } from 'lucide-react';
import { TUNABLE_FEATURES, type AdapterModel, type FeatureKey } from '@qlan-ro/mainframe-types';
import { effectiveFeature, FEATURE_LABELS } from '@/lib/model-tuning';
import { cn } from '@/lib/utils';
import { permissionLabel } from '../permission-modes';
import type { ModelPickerProps } from './picker-props';

const SHORT: Record<FeatureKey, string> = { fast: 'Fast', ultracode: 'Ultracode', adaptiveThinking: 'Adaptive' };

const CHIP =
  'flex h-6 shrink-0 items-center gap-1 rounded-[7px] pr-2 pl-1.5 text-caption font-medium text-picker-sub focus-visible:focus-line';

const ICONS: Record<FeatureKey, () => ReactNode> = {
  fast: () => <BoltMark />,
  ultracode: () => <Workflow aria-hidden className="size-3.5" strokeWidth={1.5} />,
  adaptiveThinking: () => <Brain aria-hidden className="size-3.5" strokeWidth={1.5} />,
};

interface PickerFooterProps {
  props: ModelPickerProps;
  model: AdapterModel;
  /** The provider's models, for which options to offer at all. */
  catalog: AdapterModel[];
  busy: boolean;
  permissionsOpen: boolean;
  onPermissions?: () => void;
}

export function PickerFooter({ props, model, catalog, busy, permissionsOpen, onPermissions }: PickerFooterProps) {
  const offered = TUNABLE_FEATURES.filter((f) => [model, ...catalog].some((m) => m[f.capability]));
  const { requested, requestedPlanning } = props.permissions ?? {};
  if (offered.length === 0 && !onPermissions) return null;
  return (
    <div
      data-testid="composer-model-footer"
      className="flex h-[42px] shrink-0 items-center gap-2 border-t border-picker-hair pr-3 pl-3.5"
    >
      {offered.map((feature) => (
        <FeatureChip key={feature.key} props={props} model={model} feature={feature} busy={busy} />
      ))}
      {onPermissions && requested && (
        <>
          <span className="flex-1" />
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={permissionsOpen}
            aria-label={`Permissions: ${permissionLabel(requested)}${requestedPlanning ? ', after the plan' : ''}`}
            data-testid="composer-model-permissions-chip"
            onClick={onPermissions}
            className={cn(
              CHIP,
              'gap-[5px] pr-[7px] hover:text-picker-ink',
              requested === 'yolo' && 'text-warning hover:text-warning',
            )}
          >
            <ShieldCheck
              aria-hidden
              className={cn('size-4', requested === 'yolo' ? 'text-warning' : 'text-picker-lav')}
              strokeWidth={1.5}
            />
            {permissionLabel(requested)}
            <ChevronUp aria-hidden className="ml-0.5 size-3" />
          </button>
        </>
      )}
    </div>
  );
}

interface FeatureChipProps {
  props: ModelPickerProps;
  model: AdapterModel;
  feature: (typeof TUNABLE_FEATURES)[number];
  busy: boolean;
}

function FeatureChip({ props, model, feature: f, busy }: FeatureChipProps) {
  const able = model[f.capability] === true;
  const on = able && effectiveFeature(props.chat, props.providerDefaults, f.key);
  const { label, desc } = FEATURE_LABELS[f.key];
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={!able || busy}
      title={able ? `${label}: ${desc}` : `${model.label} has no ${label}`}
      data-testid={`composer-model-${model.id}-feature-${f.key}`}
      onClick={() => props.setFeature(f.key, !on)}
      className={cn(
        CHIP,
        'bg-picker-chip enabled:hover:text-picker-ink disabled:opacity-50',
        on ? 'text-picker-ink' : '@max-[340px]/picker:gap-0 @max-[340px]/picker:px-1.5',
        on && f.key === 'fast' && 'bg-picker-fast ring-[1.5px] ring-picker-fast-ring',
      )}
    >
      <span
        className={cn(
          'flex',
          on ? (f.key === 'fast' ? 'text-picker-fast-ink' : 'text-picker-ink') : 'text-picker-mark',
        )}
      >
        {ICONS[f.key]()}
      </span>
      <span className={cn(!on && '@max-[340px]/picker:sr-only')}>{SHORT[f.key]}</span>
    </button>
  );
}

function BoltMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={14} height={14} fill="currentColor">
      <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
    </svg>
  );
}
