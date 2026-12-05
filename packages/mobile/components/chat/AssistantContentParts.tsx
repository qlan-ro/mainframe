import { View, Image, Pressable } from 'react-native';
import { useColorScheme } from 'nativewind';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { Text } from '../ui/text';
import { MV_LIGHT, MV_DARK } from '../../theme/tokens';
import { segmentActivityOf } from '../../lib/acp/segment-activity';
import { MarkdownText } from './MarkdownText';
import { SegmentActivityAccessibility } from './SegmentActivityAccessibility';
import { ToolGroupCard } from './tools/ToolGroupCard';

type ImageBlock = Extract<DisplayContent, { type: 'image' }>;
export function AssistantTextContent({
  block,
  inset,
}: {
  block: Extract<DisplayContent, { type: 'text' }>;
  inset: boolean;
}) {
  const segment = segmentActivityOf(block);
  return (
    <View testID="assistant-message-text" className={inset ? 'px-4' : ''} accessible={segment ? false : undefined}>
      {segment && <SegmentActivityAccessibility segment={segment} text={block.text} inset={inset} />}
      <MarkdownText text={block.text} />
    </View>
  );
}
export function AssistantImageContent({
  block,
  images,
  openLightbox,
  inset,
}: {
  block: ImageBlock;
  images: ImageBlock[];
  openLightbox: (index: number) => void;
  inset: boolean;
}) {
  const uri = `data:${block.mediaType};base64,${block.data}`;
  const index = images.findIndex((img) => img.data === block.data && img.mediaType === block.mediaType);
  return (
    <View className={inset ? 'px-4' : ''}>
      <Pressable onPress={() => openLightbox(Math.max(0, index))}>
        <Image source={{ uri }} style={{ width: 200, height: 200, borderRadius: 12 }} resizeMode="cover" />
      </Pressable>
    </View>
  );
}
export function AssistantToolGroupContent({ block }: { block: Extract<DisplayContent, { type: 'tool_group' }> }) {
  const items = block.calls
    .filter((call): call is Extract<DisplayContent, { type: 'tool_call' }> => call.type === 'tool_call')
    .map((call) => ({
      toolCallId: call.id,
      toolName: call.name,
      args: call.input,
      result: call.result,
      isError: call.result?.isError,
    }));
  return <ToolGroupCard args={{ items }} />;
}
export function AssistantErrorContent({ message, inset }: { message: string; inset: boolean }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View className={inset ? 'px-4' : ''}>
      <View
        style={{
          backgroundColor: t.chipBg,
          borderWidth: 0.5,
          borderColor: t.red,
          borderRadius: 11,
          paddingHorizontal: 12,
          paddingVertical: 8,
        }}
      >
        <Text style={{ color: t.red, fontSize: 14, lineHeight: 20 }}>{message}</Text>
      </View>
    </View>
  );
}
