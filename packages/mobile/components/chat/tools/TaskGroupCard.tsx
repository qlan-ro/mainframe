import { useCallback } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { Bot, ChevronRight, ChevronDown } from 'lucide-react-native';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { useToolTheme } from './shared';
import { contentKeys } from '../../../lib/acp/segment-activity';
import { EarlierStepsStatus, useEarlierStepsLoad } from './EarlierStepsStatus';
import { useRetainedState } from './retained-disclosure';

interface TaskGroupBlock {
  type: 'task_group';
  agentId: string;
  taskArgs: Record<string, unknown>;
  calls: DisplayContent[];
  result?: { content?: string; isError?: boolean };
}

interface TaskGroupCardProps {
  block: TaskGroupBlock;
  renderChild: (child: DisplayContent, key: string | number) => React.ReactNode;
}

const TOOL_LABELS: Record<string, string> = {
  Read: 'Read',
  Grep: 'Searched',
  Glob: 'Globbed',
  LS: 'Listed',
};

interface ToolGroupItem {
  toolName: string;
}

function collectToolCalls(calls: DisplayContent[], counts: Map<string, number>) {
  for (const call of calls) {
    if (call.type === 'tool_group') {
      collectToolCalls(call.calls, counts);
      continue;
    }
    if (call.type !== 'tool_call') continue;

    if (call.name === '_ToolGroup') {
      const items = (call.input?.items as ToolGroupItem[] | undefined) ?? [];
      for (const item of items) {
        const label = TOOL_LABELS[item.toolName] ?? item.toolName;
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      continue;
    }
    if (call.name === '_TaskProgress' || call.name === '_TaskGroup') continue;

    const label = TOOL_LABELS[call.name] ?? call.name;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
}

function buildSummary(calls: DisplayContent[]): string {
  const counts = new Map<string, number>();
  collectToolCalls(calls, counts);
  return [...counts.entries()]
    .map(([label, n]) => {
      if (label === 'Read') return `Read ${n} file${n > 1 ? 's' : ''}`;
      if (label === 'Searched') return `Searched ${n} pattern${n > 1 ? 's' : ''}`;
      if (label === 'Globbed') return `Globbed ${n} pattern${n > 1 ? 's' : ''}`;
      if (label === 'Listed') return `Listed ${n} dir${n > 1 ? 's' : ''}`;
      return `${n} ${label}`;
    })
    .join(' · ');
}

export function TaskGroupCard({ block, renderChild }: TaskGroupCardProps) {
  const [open, setOpen] = useRetainedState('open', false, block.agentId);
  const earlier = useEarlierStepsLoad(block.agentId);
  const t = useToolTheme();
  const agentType = (block.taskArgs?.subagent_type as string | undefined) ?? 'Task';
  const summary = buildSummary(block.calls);
  const Chevron = open ? ChevronDown : ChevronRight;

  const toggle = useCallback(() => {
    setOpen(!open);
    if (!open) earlier.onOpen();
  }, [open, earlier]);

  return (
    <View className="gap-1">
      <Pressable testID="mf-task-group-header" onPress={toggle} className="flex-row items-center gap-2 py-1">
        <View className="w-5 h-5 rounded-full items-center justify-center bg-mv-accent/15">
          <Bot color={t.accent} size={12} />
        </View>
        <Text className="text-mv-accent text-mv-13 font-semibold shrink-0">{agentType}</Text>
        {summary ? (
          <Text className="flex-1 text-mv-text-3 text-[11.5px] font-mono" numberOfLines={1} style={{ minWidth: 0 }}>
            {summary}
          </Text>
        ) : (
          <View className="flex-1" />
        )}
        <Chevron color={t.text4} size={13} />
      </Pressable>
      {open ? (
        <View className="gap-2 pl-2" style={{ marginLeft: 10, borderLeftWidth: 2, borderLeftColor: t.raised }}>
          <EarlierStepsStatus state={earlier.state} onRetry={earlier.load} />
          {contentKeys(block.calls).map((key, i) => renderChild(block.calls[i]!, key))}
        </View>
      ) : null}
    </View>
  );
}
