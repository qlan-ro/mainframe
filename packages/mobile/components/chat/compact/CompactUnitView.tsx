import { View } from 'react-native';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { segmentActivityOf } from '../../../lib/acp/segment-activity';
import { isFullCard } from '../../../lib/compact/tool-kind';
import type { DisplayUnit, SourceUnit } from '../../../lib/compact/turn-types';
import { AssistantContentBlock } from '../AssistantContentBlock';
import { AssistantImageContent, AssistantTextContent } from '../AssistantContentParts';
import type { ImageBlock } from '../AssistantMessageFrame';
import { ToolCardRouter } from '../tools';
import { useToolTheme } from '../tools/shared';
import { CompactActivityGroup } from './CompactActivityGroup';
import { CompactStepRows } from './CompactToolRow';
import { SmoothText } from './SmoothText';

type TextBlock = Extract<DisplayContent, { type: 'text' }>;
type ToolCallBlock = Extract<DisplayContent, { type: 'tool_call' }>;

interface Props {
  unit: DisplayUnit;
  images: ImageBlock[];
  openLightbox: (index: number) => void;
  /** Inside the turn's own gutter (the turn's column) or a nested transcript's (already inset). */
  inset: boolean;
  adapterId?: string;
}

/** The text of a block, or of the slice of it this unit shows; a slice keeps its own activity key. */
function textBlockOf(unit: SourceUnit, text: string): TextBlock {
  const block = unit.block as TextBlock;
  const segment = segmentActivityOf(block);
  const slice = unit.source?.startUtf16 !== undefined;
  return {
    ...block,
    text,
    ...(segment && {
      segment: {
        ...segment,
        key: slice ? `${segment.key}#${unit.blockKey.split('#').pop()}` : segment.key,
        streaming: unit.part.type === 'text' ? unit.part.running : segment.streaming,
      },
    }),
  } as TextBlock;
}

/** One unit of the Compact transcript: prose and images as ever, activity as rows. */
export function CompactUnitView({ unit, images, openLightbox, inset, adapterId }: Props) {
  const t = useToolTheme();
  const gutter = inset ? 'px-4' : '';
  if (unit.activity) {
    return (
      <View className={gutter}>
        <CompactActivityGroup group={unit.activity.group} members={unit.activity.members} />
      </View>
    );
  }
  const part = unit.part;
  switch (part.type) {
    case 'text':
      return <AssistantTextContent block={textBlockOf(unit, part.text)} inset={inset} />;
    case 'reasoning':
      return (
        <View className={gutter}>
          <SmoothText
            text={part.text}
            running={part.running}
            style={{ color: t.text3, fontSize: 14, lineHeight: 20 }}
          />
        </View>
      );
    case 'image':
      return (
        <AssistantImageContent
          block={unit.block as ImageBlock}
          images={images}
          openLightbox={openLightbox}
          inset={inset}
        />
      );
    case 'tool-call':
      return (
        <View className={gutter}>
          {isFullCard(part.toolName) ? (
            <ToolCardRouter toolCall={unit.block as ToolCallBlock} />
          ) : (
            <CompactStepRows units={[unit]} />
          )}
        </View>
      );
    default:
      return (
        <AssistantContentBlock
          block={unit.block}
          adapterId={adapterId}
          images={images}
          openLightbox={openLightbox}
          inset={inset}
        />
      );
  }
}
