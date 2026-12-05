import { View, ScrollView } from 'react-native';
import { Text } from '../../ui/text';
import { CollapsibleToolCard } from './CollapsibleToolCard';
import { FileTypeIcon } from './FileTypeIcon';
import { useFullToolResult } from './ToolResultExpand';
import { ToolResultImages } from './ToolResultImages';
import { StatusDot, resultImagesOf, shortenPath, type ToolCallProps } from './shared';
import { MV_MONO } from '../../../theme/tokens';

export function ReadFileCard({ toolCallId, args, result, isError }: ToolCallProps) {
  const filePath = String(args.file_path ?? args.path ?? '');
  const { text: resultText, control } = useFullToolResult(toolCallId, result);
  const images = resultImagesOf(result);
  const lineCount = resultText ? resultText.split('\n').length : 0;

  return (
    <CollapsibleToolCard
      variant="compact"
      bodyFlush
      header={
        <>
          <FileTypeIcon filePath={filePath} />
          <Text className="text-mv-text-3 text-xs">Read</Text>
          <Text className="text-mv-text-2 text-xs font-mono flex-1" numberOfLines={1}>
            {shortenPath(filePath)}
          </Text>
        </>
      }
      trailing={
        <View className="flex-row items-center gap-1.5">
          {lineCount > 0 ? (
            <View className="rounded-full px-2 py-0.5 bg-mv-chip-bg">
              <Text className="text-mv-text-3 text-[10.5px] font-mono">{lineCount}L</Text>
            </View>
          ) : null}
          <StatusDot result={result} isError={isError} />
        </View>
      }
      copyText={resultText || undefined}
    >
      {resultText || images ? (
        <>
          {resultText ? (
            <ScrollView style={{ maxHeight: 300 }} className="bg-mv-code-bg py-1.5">
              {resultText.split('\n').map((line, i) => (
                <View key={i} className="flex-row px-3">
                  <Text
                    className="text-right pr-2 text-mv-text-4"
                    style={{ fontFamily: MV_MONO, fontSize: 11, width: 36 }}
                  >
                    {i + 1}
                  </Text>
                  <Text className="text-mv-text-2" style={{ fontFamily: MV_MONO, fontSize: 11, flex: 1 }}>
                    {line}
                  </Text>
                </View>
              ))}
            </ScrollView>
          ) : null}
          {control ? <View className="px-3 pb-2">{control}</View> : null}
          {images ? (
            <View className="px-3 pb-2">
              <ToolResultImages images={images} />
            </View>
          ) : null}
        </>
      ) : null}
    </CollapsibleToolCard>
  );
}
