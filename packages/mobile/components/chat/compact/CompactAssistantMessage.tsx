import type { ReactNode } from 'react';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import { turnHoldsItem, unitHoldsItem } from '../../../lib/compact/find';
import type { DisplayUnit } from '../../../lib/compact/turn-types';
import { AssistantMessage } from '../AssistantMessage';
import { AssistantMessageFrame, type FrameSlot } from '../AssistantMessageFrame';
import { CompactTurnDisclosure } from './CompactTurnDisclosure';
import { CompactUnitView } from './CompactUnitView';
import { useCompactTranscript } from './CompactTranscriptContext';

interface Props {
  message: DisplayMessage;
  adapterId?: string;
  onFork?: () => Promise<void>;
  live?: boolean;
}

/**
 * The Compact transcript's assistant turn. Prose and images stay in order; routine activity folds into
 * groups; a provider turn's finished work folds behind one "Worked for" header with the final answer
 * left outside it. A message that produced nothing of its own draws like Detailed.
 */
export function CompactAssistantMessage({ message, adapterId, onFork, live }: Props) {
  const { model, isOpen } = useCompactTranscript();
  const presentation = model.messagesById.get(message.id);
  if (!presentation || presentation.native) {
    return <AssistantMessage content={message.content} adapterId={adapterId} onFork={onFork} live={live} />;
  }

  const shown: Array<{ unit: DisplayUnit; header: ReactNode | null }> = [];
  for (const unit of presentation.units) {
    const turn = unit.turnKey ? model.turns.get(unit.turnKey) : undefined;
    const hidden = unit.work && !!turn && !isOpen(turn.key);
    const header = turn && turn.available && turn.firstWorkKey === unit.key ? turn : null;
    if (header) shown.push({ unit, header: <CompactTurnDisclosure turn={header} /> });
    if (!hidden) shown.push({ unit, header: null });
  }
  if (!shown.length) return null;
  const copyText = presentation.units
    .filter((unit) => unit.part.type === 'text' && !(unit.work && unit.turnKey && !isOpen(unit.turnKey)))
    .map((unit) => (unit.part.type === 'text' ? unit.part.text : ''))
    .filter((text) => text.trim())
    .join('\n\n');

  return (
    <AssistantMessageFrame
      content={message.content}
      copyText={copyText}
      onFork={onFork}
      live={live}
      slots={({ images, openLightbox }): FrameSlot[] =>
        shown.map(({ unit, header }) => {
          const turn = unit.turnKey ? model.turns.get(unit.turnKey) : undefined;
          if (header) {
            return {
              key: `turn:${unit.turnKey}`,
              // While the turn is folded its header stands for the work under it.
              holds: (itemId) => !!turn && !isOpen(turn.key) && turnHoldsItem(model, turn, itemId),
              node: header,
            };
          }
          return {
            key: unit.key,
            holds: (itemId) => unitHoldsItem(unit, itemId),
            node: (
              <CompactUnitView unit={unit} images={images} openLightbox={openLightbox} inset adapterId={adapterId} />
            ),
          };
        })
      }
    />
  );
}
