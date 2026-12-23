'use client';

/**
 * Below the list: the model in use over its effort slider, or, while another provider's tile is
 * browsed, what picking one of its models does. Both keep the same height.
 */
import { EffortSection } from './EffortSection';
import type { ModelPickerProps } from './picker-props';
import { FAVOURITES, type PickerView } from './use-picker-view';

const chatNote = (locked: boolean) => (provider?: string) =>
  locked
    ? `Picking a model switches this chat to ${provider}. It gets the history with your next message.`
    : `Picking a model starts this chat with ${provider}.`;

function PickNote({ children }: { children?: string }) {
  return (
    <div className="flex min-h-[94px] flex-col px-3 pt-[9px] pb-[11px]">
      <p
        data-testid="composer-provider-note"
        className="my-auto px-4 text-center text-control text-balance text-picker-sub"
      >
        {children}
      </p>
    </div>
  );
}

export function PickerTune({ props, view, busy }: { props: ModelPickerProps; view: PickerView; busy: boolean }) {
  const shown = view.shownId === FAVOURITES ? undefined : view.sources.find((source) => source.id === view.shownId);
  const tuned = props.nextModel ?? props.model;
  if (!view.query.trim() && shown && shown.adapterId !== view.activeId) {
    return <PickNote>{(props.note ?? chatNote(props.locked))(shown.name)}</PickNote>;
  }
  if (!tuned) return <PickNote>{props.note?.()}</PickNote>;
  const provider = view.sources.find((source) => source.id === view.activeId)?.name ?? 'The CLI';
  const group = view.sources.find(
    (source) => source.adapterId === view.activeId && source.models.some((m) => m.id === view.currentModelId),
  )?.group;
  return <EffortSection props={props} model={tuned} provider={provider} group={group} busy={busy} />;
}
