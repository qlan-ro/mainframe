import { View, ScrollView } from 'react-native';
import { Text } from '../../ui/text';
import { Search } from 'lucide-react-native';
import { CollapsibleToolCard } from './CollapsibleToolCard';
import { useFullToolResult } from './ToolResultExpand';
import { StatusDot, useToolTheme, type ToolCallProps } from './shared';

interface SearchCardProps extends ToolCallProps {
  toolName: string;
}

export function SearchCard({ toolName, toolCallId, args, result, isError }: SearchCardProps) {
  const t = useToolTheme();
  const pattern = String(args.pattern ?? '');
  const path = args.path ? String(args.path) : '';
  const { text: resultText, control } = useFullToolResult(toolCallId, result);

  return (
    <CollapsibleToolCard
      variant="compact"
      header={
        <>
          <Search size={14} color={t.text3} />
          <Text className="text-mv-13 font-semibold text-mv-text-2 shrink-0">{toolName}</Text>
          {pattern ? (
            <>
              <Text className="text-mv-13 text-mv-text-3 shrink-0">·</Text>
              <Text className="text-mv-13 text-mv-text-2 font-mono flex-1" style={{ minWidth: 0 }} numberOfLines={1}>
                "{pattern}"
              </Text>
            </>
          ) : null}
        </>
      }
      trailing={<StatusDot result={result} isError={isError} />}
      subHeader={
        path ? (
          <View style={{ paddingLeft: 22 }}>
            <Text className="text-mv-13 text-mv-text-3 font-mono" numberOfLines={1}>
              in {path}
            </Text>
          </View>
        ) : undefined
      }
      copyText={resultText || undefined}
    >
      {resultText ? (
        <>
          <ScrollView style={{ maxHeight: 300 }}>
            <Text className="text-mv-text-3 font-mono text-[11px]">{resultText}</Text>
          </ScrollView>
          {control}
        </>
      ) : null}
    </CollapsibleToolCard>
  );
}
