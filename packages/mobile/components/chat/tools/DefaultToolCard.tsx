import { View, ScrollView } from 'react-native';
import { Text } from '../../ui/text';
import { Wrench } from 'lucide-react-native';
import { CollapsibleToolCard } from './CollapsibleToolCard';
import { useFullToolResult } from './ToolResultExpand';
import { ToolResultImages } from './ToolResultImages';
import { StatusDot, resultImagesOf, useToolTheme, type ToolCallProps } from './shared';

interface DefaultToolCardProps extends ToolCallProps {
  toolName: string;
}

export function DefaultToolCard({ toolName, toolCallId, args, result, isError }: DefaultToolCardProps) {
  const t = useToolTheme();
  const { text: resultText, control } = useFullToolResult(toolCallId, result);
  const images = resultImagesOf(result);
  const argsText = JSON.stringify(args, null, 2);

  return (
    <CollapsibleToolCard
      hideToggle
      header={
        <>
          <Wrench size={15} color={t.text3} />
          <Text className="text-mv-13 font-semibold text-mv-text" numberOfLines={1}>
            {toolName}
          </Text>
        </>
      }
      trailing={<StatusDot result={result} isError={isError} />}
      copyText={resultText || argsText}
    >
      <View className="gap-2">
        <View>
          <Text className="text-mv-12 uppercase font-semibold tracking-wider text-mv-text-3">Arguments</Text>
          <ScrollView style={{ maxHeight: 200 }}>
            <Text className="text-mv-text-3 text-[11px] font-mono">{argsText}</Text>
          </ScrollView>
        </View>
        {resultText ? (
          <View>
            <Text className="text-mv-12 uppercase font-semibold tracking-wider text-mv-text-3">Result</Text>
            <ScrollView style={{ maxHeight: 400 }}>
              <Text className="text-mv-text text-[11px] font-mono">{resultText}</Text>
            </ScrollView>
            {control}
          </View>
        ) : null}
        <ToolResultImages images={images} />
      </View>
    </CollapsibleToolCard>
  );
}
