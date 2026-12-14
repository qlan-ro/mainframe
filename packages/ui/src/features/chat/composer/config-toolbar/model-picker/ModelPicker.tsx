'use client';

/**
 * The model picker: an unboxed search across providers, the provider strip, the shown tile's
 * models, the model in use over its effort slider, and the footer's options and permissions.
 * Shared by the model control and the narrow composer's chip, which adds the permissions inline.
 * Remounts per chat and daemon, so a pick left behind never settles the next one.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { Search } from 'lucide-react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useModelFavourites } from '@/store/model-favourites';
import { MODEL_LOCKED_HINT } from '../model-report';
import { PermissionSection } from './PermissionSection';
import { PickerFooter } from './PickerFooter';
import { PickerList } from './PickerList';
import { PickerStrip } from './PickerStrip';
import { PickerTune } from './PickerTune';
import { pickerKeyDown } from './picker-keys';
import type { PickerRow } from './picker-catalog';
import type { ModelPickerProps } from './picker-props';
import { FAVOURITES, usePickerView } from './use-picker-view';
import { usePickerPick } from './use-picker-pick';

const daemonId = () => getActiveDaemon().id;
const INFO = 'px-3.5 pt-0.5 pb-1.5 text-meta/[17px] text-picker-sub wrap-anywhere';

export function ModelPicker(props: ModelPickerProps) {
  const daemon = useSyncExternalStore(subscribeActiveDaemon, daemonId, daemonId);
  return <PickerBody key={JSON.stringify([daemon, props.chat.id])} {...props} />;
}

const rowElement = (root: HTMLElement | null, key: string) =>
  [...(root?.querySelectorAll<HTMLElement>('[data-row-key]') ?? [])].find((el) => el.dataset.rowKey === key);

function PickerBody(props: ModelPickerProps) {
  const root = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const view = usePickerView(props);
  const { pending, pick, busy } = usePickerPick(props, view.activeId, view.currentModelId, () => view.setBrowse(null));
  const [sub, setSub] = useState(false);
  const [said, say] = useState('');
  const toggle = useModelFavourites((s) => s.toggle);

  const light = (key: string | null, focus = false) => {
    view.setHi(key);
    view.setSweep(null);
    const el = key && focus ? rowElement(root.current, key) : undefined;
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: 'nearest' });
  };
  const choose = (row: PickerRow, level?: Parameters<typeof pick>[1]) => {
    if (busy()) return;
    light(row.key, true);
    pick(row, level);
  };
  const toggleFavourite = (row: PickerRow) => {
    say(`${row.model.label} ${view.favourites.includes(row.key) ? 'removed from' : 'added to'} Favourites`);
    toggle(row.key);
  };
  useEffect(() => {
    const start = root.current?.querySelector<HTMLElement>('[role=option][aria-selected=true]');
    (start ?? searchField.current ?? root.current?.querySelector<HTMLElement>('[role=slider]'))?.focus({
      preventScroll: true,
    });
    start?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const closeSub = (event: PointerEvent) => {
    if (
      sub &&
      !(event.target as HTMLElement).closest('[data-picker-sub],[data-testid=composer-model-permissions-chip]')
    )
      setSub(false);
  };
  const blocked = props.locked ? (props.switchBlockedReason ?? null) : null;
  const keyDeps = { props, view, pending: pending != null, pick: choose, light, toggleFavourite };

  return (
    <div
      ref={root}
      data-testid="composer-model-picker"
      data-holds-escape={view.sweep != null || sub || undefined}
      className="@container/picker relative flex flex-col"
      onPointerDownCapture={closeSub}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && sub) {
          setSub(false);
          root.current?.querySelector<HTMLElement>('[data-testid=composer-model-permissions-chip]')?.focus();
          event.stopPropagation();
          return;
        }
        pickerKeyDown(event, { ...keyDeps, focusSearch: () => searchField.current?.focus() });
      }}
    >
      {props.modelLocked ? (
        <p data-testid="composer-model-locked" className={`${INFO} pt-2.5`}>
          {MODEL_LOCKED_HINT}
        </p>
      ) : (
        <>
          <label className="mx-3 flex h-[41px] shrink-0 items-center gap-1 border-b border-picker-hair pt-0.5 pl-px text-picker-sub focus-within:border-focus focus-within:shadow-[0_1px_0_var(--focus)]">
            <Search aria-hidden className="size-[15px] shrink-0" strokeWidth={1.5} />
            <input
              ref={searchField}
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
          <PickerStrip
            sources={view.sources}
            shownId={view.shownId}
            activeId={view.activeId}
            pending={pending != null}
            blockedReason={blocked}
            onShow={(source) => {
              view.search('');
              if (source === FAVOURITES) return view.setBrowse(FAVOURITES);
              if (!props.locked && source.adapterId !== view.activeId) void props.setAdapter(source.adapterId);
              view.setBrowse(source.id);
            }}
            onAdd={() => {
              emitSurfaceIntent({ type: 'open-settings', tab: 'providers' });
              props.onClose();
            }}
            onDown={() => view.stops[0] && light(view.stops[0], true)}
          />
          {!props.hideProviderSwitch && blocked && (
            <p data-testid="composer-provider-blocked" className={INFO}>
              {blocked}
            </p>
          )}
          {view.reportDetail && (
            <p data-testid="composer-model-current" className={INFO}>
              <span className="block">Next turn: {view.modelLabel}</span>
              <span className="block">{view.reportDetail}</span>
            </p>
          )}
          <PickerList
            props={props}
            view={view}
            pending={pending}
            pick={choose}
            light={light}
            listLabel={listLabel(view)}
          />
          <hr className="h-px shrink-0 border-0 bg-picker-hair" />
          <PickerTune props={props} view={view} busy={pending != null} />
        </>
      )}
      {props.combined && (
        <>
          <hr className="h-px shrink-0 border-0 bg-picker-hair" />
          <PermissionSection control={props.permissions} />
        </>
      )}
      {!props.modelLocked && (
        <>
          <hr className="h-px shrink-0 border-0 bg-picker-hair" />
          <PickerFooter
            props={props}
            model={props.nextModel ?? props.model ?? { id: '', label: '' }}
            catalog={view.sources.find((source) => source.id === view.activeId)?.models ?? []}
            busy={pending != null}
            permissionsOpen={sub}
            onPermissions={props.combined ? undefined : () => setSub(!sub)}
          />
        </>
      )}
      {sub && (
        <div
          data-picker-sub
          data-testid="composer-model-permissions"
          className="absolute right-1.5 bottom-[46px] z-10 w-80 max-w-[calc(100%-12px)] rounded-[10px] bg-picker shadow-picker"
        >
          <PermissionSection control={props.permissions} />
        </div>
      )}
      <span role="status" aria-live="polite" data-testid="composer-model-announcement" className="sr-only">
        {said}
      </span>
    </div>
  );
}

function listLabel(view: ReturnType<typeof usePickerView>) {
  if (view.query.trim()) return 'Models';
  if (view.shownId === FAVOURITES) return 'Favourite models';
  return `${view.sources.find((source) => source.id === view.shownId)?.name ?? 'Provider'} models`;
}
