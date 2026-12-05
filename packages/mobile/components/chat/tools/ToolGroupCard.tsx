import { View } from 'react-native';
import { Text } from '../../ui/text';
import { Layers, Search, FileText } from 'lucide-react-native';
import { StatusDot, shortenPath, useToolTheme, type ToolCallProps } from './shared';

interface GroupItem {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  result?: { content?: string; isError?: boolean };
  isError?: boolean;
}

function summaryFor(items: GroupItem[]): string {
  const counts = new Map<string, number>();
  for (const it of items) counts.set(it.toolName, (counts.get(it.toolName) ?? 0) + 1);
  const parts: string[] = [];
  if (counts.get('Read')) parts.push(`Read ${counts.get('Read')} file${counts.get('Read')! === 1 ? '' : 's'}`);
  if (counts.get('Grep')) parts.push(`Searched ${counts.get('Grep')} pattern${counts.get('Grep')! === 1 ? '' : 's'}`);
  if (counts.get('Glob')) parts.push(`Globbed ${counts.get('Glob')} pattern${counts.get('Glob')! === 1 ? '' : 's'}`);
  if (counts.get('LS')) parts.push(`Listed ${counts.get('LS')} dir${counts.get('LS')! === 1 ? '' : 's'}`);
  return parts.join(' · ') || `${items.length} tool calls`;
}

function iconFor(toolName: string, color: string) {
  if (toolName === 'Read') return <FileText size={13} color={color} />;
  if (toolName === 'Grep' || toolName === 'Glob') return <Search size={13} color={color} />;
  return <FileText size={13} color={color} />;
}

function labelFor(item: GroupItem): string {
  if (item.toolName === 'Read') return shortenPath(String(item.args.file_path ?? item.args.path ?? ''));
  if (item.toolName === 'Grep' || item.toolName === 'Glob') return String(item.args.pattern ?? '');
  return item.toolName;
}

export function ToolGroupCard({ args }: ToolCallProps) {
  const t = useToolTheme();
  const items = (args.items as GroupItem[] | undefined) ?? [];
  const anyError = items.some((i) => i.isError || i.result?.isError);
  const aggregateResult = items.some((i) => i.result !== undefined) ? 'done' : undefined;

  return (
    <View className="overflow-hidden rounded-r11 border-hairline border-mv-border bg-mv-content">
      <View testID="mf-tool-group-header" className="flex-row items-center gap-[9px] px-[13px] py-2.5">
        <Layers size={14} color={t.text3} />
        <Text className="flex-1 text-mv-text-2 text-mv-13 font-semibold" numberOfLines={1}>
          {summaryFor(items)}
        </Text>
        <StatusDot result={aggregateResult} isError={anyError} />
      </View>
      {items.length > 0 ? (
        <View className="border-t border-mv-hairline px-[13px] py-2">
          <View className="gap-1.5">
            {items.map((item) => (
              <View key={item.toolCallId} className="flex-row items-center gap-[9px]">
                {iconFor(item.toolName, t.text4)}
                <Text className="flex-1 text-mv-text-3 text-[12.5px] font-mono" numberOfLines={1}>
                  {labelFor(item)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
