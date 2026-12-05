// Mobile tooltip equivalent: long-press on description opens a modal with the full prompt.
import { useState } from 'react';
import { View, Pressable, Modal, ScrollView, TouchableOpacity } from 'react-native';
import { Text } from '../../ui/text';
import { Bot } from 'lucide-react-native';
import { ErrorDot, formatTokens, formatDuration, useToolTheme, type ToolCallProps } from './shared';

const USAGE_RE =
  /<usage>\s*total_tokens:\s*(\d+)\s*(?:\\n|\n)\s*tool_uses:\s*(\d+)\s*(?:\\n|\n)\s*duration_ms:\s*(\d+)\s*<\/usage>/;

function parseAgentUsage(result: unknown): { tokens: number; toolUses: number; durationMs: number } | null {
  const text = typeof result === 'string' ? result : '';
  const match = USAGE_RE.exec(text);
  if (!match) return null;
  return { tokens: Number(match[1]), toolUses: Number(match[2]), durationMs: Number(match[3]) };
}

export function TaskCard({ args, result, isError }: ToolCallProps) {
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const t = useToolTheme();
  const agentType = String(args.subagent_type ?? 'Task');
  const model = args.model ? String(args.model) : undefined;
  const description = String(args.description ?? args.prompt ?? '');
  const truncatedDesc = description.length > 80 ? description.slice(0, 80) + '…' : description;
  const usage = parseAgentUsage(result);
  const isDone = result !== undefined;
  const promptForTooltip = (() => {
    const p = String(args.prompt ?? args.description ?? '');
    if (!p) return null;
    return p.length > 600 ? p.slice(0, 600) + '…' : p;
  })();

  return (
    <View className="gap-1">
      <View className="flex-row items-center gap-2 py-0.5">
        <View className="w-5 h-5 rounded-full items-center justify-center bg-mv-accent/15">
          <Bot color={t.accent} size={12} />
        </View>
        <Text className="text-mv-accent text-mv-13 font-semibold">{agentType}</Text>
        {model ? <Text className="text-mv-text-4 text-[11px] font-mono">{model}</Text> : null}
        <View className="flex-1" />
        {!isDone ? <View className="w-2 h-2 rounded-full bg-mv-text-4" style={{ opacity: 0.6 }} /> : null}
        {isDone && usage ? (
          <Text className="text-mv-text-4 text-[11px] font-mono">
            {usage.toolUses} tool uses · {formatTokens(usage.tokens)} tokens · {formatDuration(usage.durationMs)}
          </Text>
        ) : null}
        <ErrorDot isError={isError} />
      </View>
      {description ? (
        <Pressable onLongPress={() => promptForTooltip && setTooltipOpen(true)} className="pl-7">
          <Text className="text-mv-text-3 text-[12.5px]" numberOfLines={1}>
            {truncatedDesc}
          </Text>
        </Pressable>
      ) : null}
      {promptForTooltip ? (
        <Modal visible={tooltipOpen} transparent animationType="fade" onRequestClose={() => setTooltipOpen(false)}>
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => setTooltipOpen(false)}
            className="flex-1 justify-center items-center px-6"
            style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}
          >
            <View className="rounded-r13 p-4 max-w-full bg-mv-pop-bg" style={{ maxHeight: '70%' }}>
              <ScrollView>
                <Text className="text-mv-text text-mv-13 font-mono" style={{ lineHeight: 20 }}>
                  {promptForTooltip}
                </Text>
              </ScrollView>
            </View>
          </TouchableOpacity>
        </Modal>
      ) : null}
    </View>
  );
}
