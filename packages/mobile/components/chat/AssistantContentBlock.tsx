import { memo } from 'react';
import { View } from 'react-native';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { ToolCardRouter } from './tools';
import { TaskGroupCard } from './tools/TaskGroupCard';
import {
  AssistantErrorContent,
  AssistantImageContent,
  AssistantTextContent,
  AssistantToolGroupContent,
} from './AssistantContentParts';

interface ContentBlockProps {
  block: DisplayContent;
  adapterId?: string;
  images: Extract<DisplayContent, { type: 'image' }>[];
  openLightbox: (index: number) => void;
  inset?: boolean;
}
export const AssistantContentBlock = memo(function ContentBlock({
  block,
  adapterId,
  images,
  openLightbox,
  inset = true,
}: ContentBlockProps) {
  const gutter = inset ? 'px-4' : '';
  switch (block.type) {
    case 'text':
      return <AssistantTextContent block={block} inset={inset} />;
    case 'image':
      return <AssistantImageContent block={block} images={images} openLightbox={openLightbox} inset={inset} />;
    case 'tool_call':
      return (
        <View className={gutter}>
          <ToolCardRouter toolCall={block} />
        </View>
      );
    case 'tool_group':
      return (
        <View className={gutter}>
          <AssistantToolGroupContent block={block} />
        </View>
      );
    case 'task_group':
      return (
        <View className={gutter}>
          <TaskGroupCard
            block={block}
            renderChild={(call, key) => (
              <AssistantContentBlock
                key={key}
                block={call}
                adapterId={adapterId}
                images={images}
                openLightbox={openLightbox}
                inset={false}
              />
            )}
          />
        </View>
      );
    case 'error':
      return <AssistantErrorContent message={block.message} inset={inset} />;
    default:
      return null;
  }
});
