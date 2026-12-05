/** The turn an accumulated item belongs to, as its `_meta["_mainframe.dev"].turn` stamp names it (todo #467). */
import { MAINFRAME_META_NAMESPACE } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';

export function turnIdOf(item: AccumulatedItem): string | undefined {
  const turn = (item.meta?.[MAINFRAME_META_NAMESPACE] as { turn?: { id?: unknown } } | undefined)?.turn;
  return typeof turn?.id === 'string' ? turn.id : undefined;
}
