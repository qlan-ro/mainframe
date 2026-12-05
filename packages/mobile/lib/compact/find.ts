import { blockHoldsItem } from '../find-target';
import type { DisplayUnit, SourceUnit, TurnDisclosure, TurnPresentation } from './turn-types';

/** The source units a display unit stands for. */
export function unitMembers(unit: DisplayUnit): readonly SourceUnit[] {
  return unit.activity?.members ?? [unit];
}

export function unitHoldsItem(unit: DisplayUnit, itemId: string): boolean {
  return unitMembers(unit).some((member) => blockHoldsItem(member.block, itemId));
}

/** Whether a folded turn's work holds the item, so the turn's header row can stand in for it. */
export function turnHoldsItem(model: TurnPresentation, turn: TurnDisclosure, itemId: string): boolean {
  return turn.workKeys.some((key) => {
    const unit = model.unitOf.get(key);
    return !!unit && unitHoldsItem(unit, itemId);
  });
}

/** The row a unit appears in: its own message, or the message carrying the header of the turn folded over it. */
function rowOfUnit(model: TurnPresentation, isOpen: (turnKey: string) => boolean, unit: DisplayUnit): string {
  if (unit.work && unit.turnKey && !isOpen(unit.turnKey)) {
    const header = model.turns.get(unit.turnKey)?.firstWorkKey;
    const owner = header ? model.unitOf.get(header) : undefined;
    if (owner) return owner.messageId;
  }
  return unit.messageId;
}

export interface FindResolution {
  /** The message row that shows the hit. */
  rowId: string;
  /** A slot inside the row stands for the item, so the row itself should not be tinted. */
  slotted: boolean;
}

/**
 * Where a find hit lands in the Compact transcript. A hit in a message the transcript folded into a group
 * or a closed turn lands on that group's or turn's row, not on the message that is no longer drawn.
 */
export function resolveFind(
  model: TurnPresentation,
  isOpen: (turnKey: string) => boolean,
  messageId: string,
  itemId?: string,
): FindResolution {
  if (itemId !== undefined) {
    for (const message of model.messages) {
      for (const unit of message.units) {
        if (unitHoldsItem(unit, itemId)) return { rowId: rowOfUnit(model, isOpen, unit), slotted: true };
      }
    }
  }
  const first = model.sourcesByMessage.get(messageId)?.[0];
  const unit = first && model.unitOf.get(first.key);
  return { rowId: unit ? rowOfUnit(model, isOpen, unit) : messageId, slotted: false };
}
