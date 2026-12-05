import { View, ScrollView } from 'react-native';
import { Text } from '../../ui/text';
import { CollapsibleToolCard } from './CollapsibleToolCard';
import { FileTypeIcon } from './FileTypeIcon';
import { StatusDot, shortenPath, type ToolCallProps } from './shared';
import { editDiffStats } from '../../../lib/compact/diff-stats';

interface DiffHunk {
  lines: string[];
}

export function EditFileCard({ args, result, isError }: ToolCallProps) {
  const filePath = String(args.file_path ?? '');
  const structuredPatch = (result as { structuredPatch?: DiffHunk[] } | undefined)?.structuredPatch;
  const { added, removed } = editDiffStats(result) ?? { added: 0, removed: 0 };

  return (
    <CollapsibleToolCard
      defaultOpen
      bodyFlush
      header={
        <>
          <FileTypeIcon filePath={filePath} />
          <Text className="text-mv-text-3 text-xs">Edit</Text>
          <Text className="text-mv-text text-[13px] font-mono font-medium flex-1" numberOfLines={1}>
            {shortenPath(filePath)}
          </Text>
        </>
      }
      trailing={
        <View className="flex-row items-center gap-1.5">
          {added > 0 ? <Text className="text-mv-green text-[11.5px] font-mono font-semibold">+{added}</Text> : null}
          {removed > 0 ? <Text className="text-mv-red text-[11.5px] font-mono font-semibold">−{removed}</Text> : null}
          <StatusDot result={result} isError={isError} />
        </View>
      }
    >
      {structuredPatch ? (
        <ScrollView horizontal style={{ maxHeight: 300 }}>
          <View className="bg-mv-code-bg py-1.5">
            {structuredPatch.map((hunk, hi) =>
              hunk.lines.slice(0, 50).map((line, li) => {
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
      ) : null}
    </CollapsibleToolCard>
  );
}
