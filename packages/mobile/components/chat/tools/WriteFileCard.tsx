import { View, ScrollView } from 'react-native';
import { Text } from '../../ui/text';
import { CollapsibleToolCard } from './CollapsibleToolCard';
import { FileTypeIcon } from './FileTypeIcon';
import { StatusDot, shortenPath, type ToolCallProps } from './shared';
import { writeAddedLines } from '../../../lib/compact/diff-stats';

interface DiffHunk {
  lines: string[];
}

export function WriteFileCard({ args, result, isError }: ToolCallProps) {
  const filePath = String(args.file_path ?? '');
  const content = String(args.content ?? '');
  const structuredPatch = (result as { structuredPatch?: DiffHunk[] } | undefined)?.structuredPatch;
  const added = writeAddedLines(result, content);

  return (
    <CollapsibleToolCard
      defaultOpen
      bodyFlush
      header={
        <>
          <FileTypeIcon filePath={filePath} />
          <Text className="text-mv-text-3 text-xs">Write</Text>
          <Text className="text-mv-text text-[13px] font-mono font-medium flex-1" numberOfLines={1}>
            {shortenPath(filePath)}
          </Text>
        </>
      }
      trailing={
        <View className="flex-row items-center gap-1.5">
          {added > 0 ? <Text className="text-mv-green text-[11.5px] font-mono font-semibold">+{added}</Text> : null}
          <StatusDot result={result} isError={isError} />
        </View>
      }
      copyText={content || undefined}
    >
      {structuredPatch ? (
        <ScrollView horizontal style={{ maxHeight: 300 }}>
          <View className="bg-mv-code-bg py-1.5">
            {structuredPatch.map((hunk, hi) =>
              hunk.lines.slice(0, 100).map((line, li) => {
                const isAdded = line.startsWith('+');
                const isRemoved = line.startsWith('-');
                return (
                  <View
                    key={`${hi}-${li}`}
                    className={`px-3 py-px ${isAdded ? 'bg-mv-green/10' : isRemoved ? 'bg-mv-red/10' : ''}`}
                  >
                    <Text
                      className={`font-mono text-[11.5px] leading-[17px] ${
                        isAdded ? 'text-mv-term-green' : isRemoved ? 'text-mv-red' : 'text-mv-text-2'
                      }`}
                    >
                      {line}
                    </Text>
                  </View>
                );
              }),
            )}
          </View>
        </ScrollView>
      ) : content ? (
        <ScrollView horizontal style={{ maxHeight: 300 }}>
          <View className="bg-mv-code-bg py-1.5">
            {content
              .split('\n')
              .slice(0, 200)
              .map((line, i) => (
                <View key={i} className="px-3 py-px bg-mv-green/10">
                  <Text className="font-mono text-[11.5px] leading-[17px] text-mv-term-green">+ {line}</Text>
                </View>
              ))}
          </View>
        </ScrollView>
      ) : null}
    </CollapsibleToolCard>
  );
}
