'use client';

/**
 * Below the list: the model in use over its effort slider, or, while another provider's tile is
 * browsed, what picking one of its models does. Both keep the same height.
 */
import { EffortSection } from './EffortSection';
import type { ModelPickerProps } from './picker-props';
import { FAVOURITES, type PickerView } from './use-picker-view';

export function PickerTune({ props, view, busy }: { props: ModelPickerProps; view: PickerView; busy: boolean }) {
  const shown = view.shownId === FAVOURITES ? undefined : view.sources.find((source) => source.id === view.shownId);
  const tuned = props.nextModel ?? props.model;
  if (!view.query.trim() && shown && shown.adapterId !== view.activeId) {
    return (
      <div className="flex min-h-[94px] flex-col px-3 pt-[9px] pb-[11px]">
        <p
          data-testid="composer-provider-note"
          className="my-auto px-4 text-center text-control text-balance text-picker-sub"
        >
          {props.locked
            ? `Picking a model switches this chat to ${shown.name}. It gets the history with your next message.`
            : `Picking a model starts this chat with ${shown.name}.`}
        </p>
      </div>
    );
  }
  if (!tuned) return <div className="min-h-[94px]" />;
  const provider = view.sources.find((source) => source.id === view.activeId)?.name ?? 'The CLI';
  const group = view.sources.find(
    (source) => source.adapterId === view.activeId && source.models.some((m) => m.id === view.currentModelId),
  )?.group;
  return <EffortSection props={props} model={tuned} provider={provider} group={group} busy={busy} />;
}
