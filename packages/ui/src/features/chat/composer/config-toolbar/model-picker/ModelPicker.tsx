'use client';

/**
 * The model picker: an unboxed search across providers, the provider strip, the shown tile's
 * models, the model in use over its effort slider, and the footer's options and permissions.
 * Shared by the model control and the narrow composer's chip, which adds the permissions inline.
 * A side chat keeps its parent's provider, so it has no strip. In a short window the list gives
 * up rows first, then everything above the footer scrolls. Remounts per chat and daemon, so a
 * pick left behind never settles the next one.
 */
import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import { UsagePill } from '@/features/quota/UsagePill';
import { Search } from 'lucide-react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { MODEL_LOCKED_HINT } from '../model-report';
import { PermissionSection } from './PermissionSection';
import { PickerFooter } from './PickerFooter';
import { PickerList, type PickerListProps } from './PickerList';
import { PickerStrip } from './PickerStrip';
import { PickerTune } from './PickerTune';
import { pickerKeyDown } from './picker-keys';
import type { PickerRow } from './picker-catalog';
import type { ModelPickerProps } from './picker-props';
import { FAVOURITES, usePickerView, type PickerView } from './use-picker-view';
import { usePickerPick } from './use-picker-pick';
import { useFavouriteToggle, usePermissionsPanel } from './use-picker-panels';

const daemonId = () => getActiveDaemon().id;
const INFO = 'px-3.5 pt-0.5 pb-1.5 text-meta/[17px] text-picker-sub wrap-anywhere';

export function ModelPicker(props: ModelPickerProps) {
  const daemon = useSyncExternalStore(subscribeActiveDaemon, daemonId, daemonId);
  return <PickerBody key={JSON.stringify([daemon, props.chat.id])} {...props} />;
}

const rowElement = (root: HTMLElement | null, key: string) =>
  [...(root?.querySelectorAll<HTMLElement>('[data-row-key]') ?? [])].find((el) => el.dataset.rowKey === key);

/** Lights a stop, and focuses it when asked and the list holds it. */
function lightStop(view: PickerView, root: HTMLElement | null, key: string | null, focus: boolean) {
  view.setHi(key);
  view.setSweep(null);
  const el = key && focus ? rowElement(root, key) : undefined;
  el?.focus({ preventScroll: true });
  el?.scrollIntoView?.({ block: 'nearest' });
}

function useOpeningFocus(root: RefObject<HTMLElement | null>, searchField: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const start = root.current?.querySelector<HTMLElement>('[role=option][aria-selected=true]');
    (start ?? searchField.current ?? root.current?.querySelector<HTMLElement>('[role=slider]'))?.focus({
      preventScroll: true,
    });
    start?.scrollIntoView?.({ block: 'nearest' });
  }, [root, searchField]);
}

function PickerBody(props: ModelPickerProps) {
  const root = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const view = usePickerView(props);
  const { pending, pick, busy } = usePickerPick(props, view.activeId, view.currentModelId, () => view.setBrowse(null));
  const sub = usePermissionsPanel(root);
  const focusSearch = () => searchField.current?.focus();
  const light = (key: string | null, focus = false) => lightStop(view, root.current, key, focus);
  const choose = (row: PickerRow, level?: Parameters<typeof pick>[1]) => {
    if (busy()) return;
    light(row.key, true);
    pick(row, level);
  };
  const { said, toggleFavourite } = useFavouriteToggle(view, light, focusSearch);
  useOpeningFocus(root, searchField);
  const keyDeps = { view, pending: pending != null, pick: choose, light, toggleFavourite, focusSearch };

  return (
    <div
      ref={root}
      data-testid="composer-model-picker"
      data-holds-escape={view.sweep != null || sub.open || undefined}
      className="@container/picker relative flex min-h-0 flex-col"
      onPointerDownCapture={sub.closeOutside}
      onKeyDown={(event) => sub.escape(event) || pickerKeyDown(event, keyDeps)}
    >
      <PickerMain
        props={props}
        view={view}
        pending={pending}
        pick={choose}
        light={light}
        toggleFavourite={toggleFavourite}
        searchField={searchField}
      />
      <PickerBase props={props} view={view} busy={pending != null} sub={sub} />
      <span role="status" aria-live="polite" data-testid="composer-model-announcement" className="sr-only">
        {said}
      </span>
    </div>
  );
}

type PickerMainProps = Omit<PickerListProps, 'listLabel'> & { searchField: RefObject<HTMLInputElement | null> };

function PickerMain({ searchField, ...list }: PickerMainProps) {
  const { props, view, pending } = list;
  return (
    <div data-scrollbar="none" className="flex min-h-0 shrink flex-col overflow-y-auto overscroll-contain">
      {props.modelLocked ? (
        <p data-testid="composer-model-locked" className={`${INFO} pt-2.5`}>
          {MODEL_LOCKED_HINT}
        </p>
      ) : (
        <>
          <PickerSearch field={searchField} view={view} />
          {!props.hideProviderSwitch && (
            <ProviderSwitch props={props} view={view} pending={pending != null} light={list.light} />
          )}
          {view.reportDetail && (
            <p data-testid="composer-model-current" className={INFO}>
              <span className="block">Next turn: {view.modelLabel}</span>
              <span className="block">{view.reportDetail}</span>
            </p>
          )}
          <UsagePill provider={view.sources.find((source) => source.id === view.shownId)?.adapterId ?? view.activeId} />
          <PickerList {...list} listLabel={listLabel(view)} />
          <hr className="h-px shrink-0 border-0 bg-picker-hair" />
          <PickerTune props={props} view={view} busy={pending != null} />
        </>
      )}
      {props.combined && props.permissions && (
        <>
          <hr className="h-px shrink-0 border-0 bg-picker-hair" />
          <PermissionSection control={props.permissions} />
        </>
      )}
    </div>
  );
}

function PickerSearch({ field, view }: { field: RefObject<HTMLInputElement | null>; view: PickerView }) {
  return (
    <label className="mx-3 flex h-[41px] shrink-0 items-center gap-1 border-b border-picker-hair pt-0.5 pl-px text-picker-sub focus-within:border-focus focus-within:shadow-[0_1px_0_var(--focus)]">
      <Search aria-hidden className="size-[15px] shrink-0" strokeWidth={1.5} />
      <input
        ref={field}
        data-picker-search
        data-testid="composer-model-search"
        type="text"
        value={view.query}
        onChange={(event) => view.search(event.target.value)}
        placeholder="Search models…"
        aria-label="Search models"
        className="h-7 min-w-0 flex-1 bg-transparent text-row text-picker-ink outline-none placeholder:text-picker-sub"
      />
    </label>
  );
}

interface ProviderSwitchProps {
  props: ModelPickerProps;
  view: PickerView;
  pending: boolean;
  light: PickerListProps['light'];
}

function ProviderSwitch({ props, view, pending, light }: ProviderSwitchProps) {
  const blocked = props.locked ? (props.switchBlockedReason ?? null) : null;
  return (
    <>
      <PickerStrip
        sources={view.sources}
        shownId={view.shownId}
        activeId={view.activeId}
        pending={pending}
        blockedReason={blocked}
        onShow={(source) => {
          view.search('');
          if (source === FAVOURITES) return view.setBrowse(FAVOURITES);
          // A draft hears every tile: going back to its own provider outranks one still loading.
          if (!props.locked && (props.draftMode || source.adapterId !== view.activeId))
            void props.setAdapter(source.adapterId);
          view.setBrowse(source.id);
        }}
        onAdd={() => {
          emitSurfaceIntent({ type: 'open-settings', tab: 'providers' });
          props.onClose();
        }}
        onDown={() => view.stops[0] && light(view.stops[0], true)}
      />
      {blocked && (
        <p data-testid="composer-provider-blocked" className={INFO}>
          {blocked}
        </p>
      )}
    </>
  );
}

interface PickerBaseProps {
  props: ModelPickerProps;
  view: PickerView;
  busy: boolean;
  sub: ReturnType<typeof usePermissionsPanel>;
}

/** The footer, and the permissions panel its chip opens above it. */
function PickerBase({ props, view, busy, sub }: PickerBaseProps) {
  return (
    <>
      {!props.modelLocked && (
        <PickerFooter
          props={props}
          model={props.nextModel ?? props.model ?? { id: '', label: '' }}
          catalog={view.sources.find((source) => source.id === view.activeId)?.models ?? []}
          busy={busy}
          permissionsOpen={sub.open}
          onPermissions={props.combined || !props.permissions ? undefined : sub.toggle}
        />
      )}
      {sub.open && props.permissions && (
        <div
          data-picker-sub
          data-testid="composer-model-permissions"
          className="absolute right-1.5 bottom-[46px] z-10 max-h-[calc(100%-52px)] w-80 max-w-[calc(100%-12px)] overflow-y-auto rounded-[10px] bg-picker shadow-picker"
        >
          <PermissionSection control={props.permissions} />
        </div>
      )}
    </>
  );
}

function listLabel(view: PickerView) {
  if (view.query.trim()) return 'Models';
  if (view.shownId === FAVOURITES) return 'Favourite models';
  return `${view.sources.find((source) => source.id === view.shownId)?.name ?? 'Provider'} models`;
}
