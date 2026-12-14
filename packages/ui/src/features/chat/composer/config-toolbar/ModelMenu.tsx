'use client';

/**
 * The model menu's body: provider tabs, the shown provider's models, then the
 * selected model's effort and options. Shared by the model control and the
 * combined chip that replaces it in a narrow composer (C6).
 */

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { AdapterInfo, AdapterModel, Chat, EffortLevel, FeatureKey } from '@qlan-ro/mainframe-types';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DropdownMenuLabel } from '@/components/ui/dropdown-menu';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { displayEffort, effortOptions, EFFORT_META, type TuningDefaults } from '@/lib/model-tuning';
import { ModelMenuRow } from './ModelMenuRow';
import { ModelTuning } from './ModelTuning';
import { groupSlug, modelRows, partitionModels } from './model-menu-rows';
import { modelReport } from './model-report';
import { PROVIDER_PICK_FOOTER, PROVIDER_SWITCH_FOOTER } from './provider-switch';
import { ProviderTabs } from './ProviderTabs';
import type { ProviderSwitchRequest } from './use-provider-switch';

export interface ModelMenuProps {
  chat: Chat;
  adapters: AdapterInfo[];
  /** The resolved active adapter (chat's adapter, else default). */
  adapter: AdapterInfo | null;
  model: AdapterModel | null;
  /** The model the next prompt goes out with; `model` when the same. */
  nextModel?: AdapterModel | null;
  /** What the provider last reported running. */
  runningModel?: AdapterModel | null;
  showCurrentModel?: boolean;
  /** True once the chat has messages: a provider tab then browses its catalog,
   *  and picking one of its models switches the chat in place. */
  locked: boolean;
  /** Why switching providers is unavailable right now (shown on the tabs), or null. */
  switchBlockedReason?: string | null;
  onSwitchProvider?: (request: ProviderSwitchRequest, onSettled?: () => void) => void;
  providerDefaults?: TuningDefaults;
  setAdapter: (adapterId: string) => void;
  setModel: (model: string, onSettled?: () => void) => boolean | void;
  draftMode?: boolean;
  setEffort: (effort: EffortLevel) => void;
  setFeature: (key: FeatureKey, on: boolean) => void;
  /** Hides the provider tabs (side chats: the adapter is a copy of the parent's). */
  hideProviderSwitch?: boolean;
}

interface ActiveModel {
  activeId: string;
  active: AdapterInfo | null;
  /** The provider's name: the trigger shows no dot, so its label carries it. */
  providerLabel: string;
  currentModelId: string;
  modelLabel: string;
  /** Null for a model with no effort axis, or while the effort is unknown. */
  effortLabel: string | null;
  /** What the provider last reported, when it differs from the next turn's model. */
  report: string | null;
  /** The menu's account of the provider's report. */
  reportDetail: string | null;
}

/** What the trigger reads, and the menu's starting point. */
export function activeModel({
  chat,
  adapters,
  adapter,
  model,
  nextModel = model,
  runningModel = null,
  showCurrentModel = false,
  providerDefaults,
}: ModelMenuProps): ActiveModel {
  const active = adapter ?? adapters.find((a) => a.installed) ?? adapters[0] ?? null;
  const currentModelId = model?.id ?? chat.model ?? '';
  const { report, reportDetail } = modelReport(nextModel, runningModel, active?.name ?? 'The CLI', showCurrentModel);
  const displayed = nextModel ?? { id: '', label: '' };
  const modelLabel =
    (nextModel && nextModel !== model ? nextModel.label : undefined) ??
    modelRows(active, currentModelId).find((m) => m.id === currentModelId)?.label ??
    (currentModelId || (active?.name ?? ''));
  const effort =
    chat.sessionEffort || effortOptions(displayed).length > 0
      ? displayEffort(chat, displayed, providerDefaults).value
      : null;
  const effortLabel = effort ? EFFORT_META[effort].label : null;
  const activeId = chat.adapterId ?? active?.id ?? '';
  const providerLabel = adapters.find((a) => a.id === activeId)?.name ?? active?.name ?? activeId;
  return { activeId, active, providerLabel, currentModelId, modelLabel, effortLabel, report, reportDetail };
}

interface ModelSectionProps {
  label: string;
  testId: string;
  /** A section holding the checked model starts open — the selection must never load hidden. */
  containsCurrent: boolean;
  children: ReactNode;
}

/** Secondary model sections (Older models, catalog groups) fold away by default. */
function CollapsibleModelSection({ label, testId, containsCurrent, children }: ModelSectionProps) {
  const [expanded, setExpanded] = useState(containsCurrent);
  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <CollapsibleTrigger
        data-testid={testId}
        className="flex w-full items-center gap-1 rounded-sm px-2.5 py-1.5 text-meta/[1.45] font-medium text-muted-foreground hover:text-foreground focus-visible:focus-line-inset"
      >
        {expanded ? <ChevronDown className="size-3 shrink-0" /> : <ChevronRight className="size-3 shrink-0" />}
        <span className="min-w-0 truncate" title={label}>
          {label}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}

const daemonId = () => getActiveDaemon().id;

export function ModelMenu(props: ModelMenuProps) {
  const daemon = useSyncExternalStore(subscribeActiveDaemon, daemonId, daemonId);
  return <ModelMenuBody key={JSON.stringify([daemon, props.chat.id])} {...props} />;
}

function ModelMenuBody(props: ModelMenuProps) {
  const { chat, adapters, model, nextModel = model, locked, providerDefaults } = props;
  // Mid-session, a tab only browses: which provider's catalog the menu shows.
  const [browseId, setBrowseId] = useState<string | null>(null);
  const { activeId, active, currentModelId, modelLabel, reportDetail } = activeModel(props);
  const [pending, setPending] = useState(false);
  const pendingPick = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      pendingPick.current = null;
    },
    [],
  );
  const shownId = locked ? (browseId ?? activeId) : activeId;
  const browsingOther = shownId !== activeId;
  const shown = browsingOther ? (adapters.find((a) => a.id === shownId) ?? active) : active;
  const catalog = partitionModels(modelRows(shown, browsingOther ? '' : currentModelId));
  const tuned = browsingOther ? null : nextModel;

  const onPickModel = (id: string): boolean => {
    if (pendingPick.current || (!browsingOther && id === currentModelId)) return true;
    const target = { adapterId: shownId, model: id };
    const settled = () => {
      if (pendingPick.current !== settled) return;
      pendingPick.current = null;
      setPending(false);
      if (browsingOther) setBrowseId(null);
    };
    if (!props.draftMode) {
      pendingPick.current = settled;
      setPending(true);
    }
    if (browsingOther) {
      if (props.onSwitchProvider) props.onSwitchProvider(target, settled);
      else settled();
    } else if (props.setModel(id, settled)) return false;
    return true;
  };
  const renderRow = (m: AdapterModel) => (
    <ModelMenuRow
      key={m.id}
      option={m}
      inactive={pending}
      active={!browsingOther && m.id === currentModelId}
      onSelect={onPickModel}
    />
  );
  const holdsCurrent = (models: AdapterModel[]) => !browsingOther && models.some((m) => m.id === currentModelId);

  return (
    <>
      {/* Non-item chrome holding real buttons — keystrokes stay here rather than
          driving the menu's typeahead. Escape still closes. */}
      {!props.hideProviderSwitch && (
        <>
          <div
            className="px-1.5 pt-1 pb-1.5"
            onKeyDown={(e) => {
              if (e.key !== 'Escape') e.stopPropagation();
            }}
          >
            <ProviderTabs
              adapters={adapters}
              selectedId={shownId}
              activeId={activeId}
              pending={pending}
              blockedReason={locked ? (props.switchBlockedReason ?? null) : null}
              onSelect={(id) => {
                if (pending) return;
                if (locked) setBrowseId(id);
                else if (id !== activeId) props.setAdapter(id);
              }}
            />
            {locked && props.switchBlockedReason && (
              <p data-testid="composer-provider-blocked" className="px-1 pt-1.5 text-meta/[1.45] text-muted-foreground">
                {props.switchBlockedReason}
              </p>
            )}
          </div>
        </>
      )}
      {reportDetail && (
        <DropdownMenuLabel data-testid="composer-model-current" className="wrap-anywhere">
          Next turn: {modelLabel}
          <br />
          {reportDetail}
        </DropdownMenuLabel>
      )}

      <div>
        <DropdownMenuLabel>{shown?.name ?? 'Models'} models</DropdownMenuLabel>
        {catalog.current.map(renderRow)}
        {catalog.older.length > 0 && (
          <CollapsibleModelSection
            label="Older models"
            testId="composer-model-older-header"
            containsCurrent={holdsCurrent(catalog.older)}
          >
            {catalog.older.map(renderRow)}
          </CollapsibleModelSection>
        )}
        {catalog.groups.map(([label, models]) => (
          <CollapsibleModelSection
            key={label}
            label={label}
            testId={`composer-model-group-header-${groupSlug(label)}`}
            containsCurrent={holdsCurrent(models)}
          >
            {models.map(renderRow)}
          </CollapsibleModelSection>
        ))}
      </div>

      {tuned && (
        <ModelTuning
          model={tuned}
          disabled={pending}
          chat={chat}
          providerDefaults={providerDefaults}
          setEffort={props.setEffort}
          setFeature={props.setFeature}
        />
      )}
      {!props.hideProviderSwitch && (
        <p data-testid="composer-provider-footer" className="px-2 pt-2 pb-1 text-xs text-muted-foreground">
          {locked ? PROVIDER_SWITCH_FOOTER : PROVIDER_PICK_FOOTER}
        </p>
      )}
    </>
  );
}
