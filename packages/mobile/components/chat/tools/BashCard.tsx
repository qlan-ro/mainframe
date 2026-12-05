import { View, Pressable, ScrollView } from 'react-native';
import { Text } from '../../ui/text';
import { Terminal } from 'lucide-react-native';
import { CollapsibleToolCard } from './CollapsibleToolCard';
import { useFullToolResult } from './ToolResultExpand';
import { StatusDot, useToolTheme, type ToolCallProps } from './shared';
import { useRetainedState } from './retained-disclosure';

const TRUNCATE = 80;
const COLLAPSED_LINES = 6;

export function BashCard({ toolCallId, args, result, isError }: ToolCallProps) {
  const t = useToolTheme();
  const [showAll, setShowAll] = useRetainedState('all', false);
  const command = String(args.command ?? '');
  const description = args.description ? String(args.description) : '';
  const truncatedCmd = command.length > TRUNCATE ? command.slice(0, TRUNCATE) + '…' : command;
  const { text: resultText, control } = useFullToolResult(toolCallId, result, 'terminal');
  const outLines = resultText ? resultText.split('\n') : [];
  const visibleLines = showAll ? outLines : outLines.slice(0, COLLAPSED_LINES);
  const hiddenCount = outLines.length - visibleLines.length;

  return (
    <CollapsibleToolCard
      defaultOpen
      header={
        <>
          <Terminal size={15} color={t.text3} />
          <Text className="font-mono text-[12.5px] text-mv-text flex-1" numberOfLines={1}>
            {truncatedCmd}
          </Text>
        </>
      }
      trailing={<StatusDot result={result} isError={isError} />}
      subHeader={
        description ? (
          // Indent matches header layout: terminal icon (15px) + gap-2 (8px) = 23px
          <Text className="text-mv-13 text-mv-text-3" numberOfLines={1} style={{ paddingLeft: 23 }}>
            {description}
          </Text>
        ) : undefined
      }
      bodyFlush
      copyText={resultText ? `$ ${command}\n${resultText}` : undefined}
    >
      {resultText ? (
        <View className="m-1.5 overflow-hidden rounded-[9px] bg-mv-term-bg p-1.5">
          <Text className="font-mono text-[11.5px] leading-[17px] text-mv-term-cyan" numberOfLines={1}>
            {'$ '}
            {truncatedCmd}
          </Text>
          <ScrollView testID="mf-bash-output-scroll" horizontal showsHorizontalScrollIndicator={false}>
            <View>
              {visibleLines.map((line, i) => (
                <Text
                  key={i}
                  className={`font-mono text-[11.5px] leading-[17px] ${
                    line.startsWith('✓') ? 'text-mv-term-green' : 'text-mv-term-cmt'
                  }`}
                >
                  {line}
                </Text>
              ))}
            </View>
          </ScrollView>
          {hiddenCount > 0 ? (
            <Pressable testID="mf-bash-expand" onPress={() => setShowAll(true)} className="pt-1">
              <Text className="font-mono text-[11.5px] text-mv-term-cmt">Show {hiddenCount} more ⌄</Text>
            </Pressable>
          ) : null}
          {control}
        </View>
      ) : null}
    </CollapsibleToolCard>
  );
}
