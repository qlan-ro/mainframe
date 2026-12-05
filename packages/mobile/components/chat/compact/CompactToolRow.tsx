import { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { Text } from '../../ui/text';
import { MV_MONO } from '../../../theme/tokens';
import { disclosureKey } from '../../../store/disclosure';
import { buildCompactRows } from '../../../lib/compact/build-compact-rows';
import type { CompactToolRow as ToolRow } from '../../../lib/compact/types';
import type { SourceUnit } from '../../../lib/compact/turn-types';
import { ToolCardRouter } from '../tools';
import { EarlierStepsStatus, useEarlierStepsLoad } from '../tools/EarlierStepsStatus';
import { useToolTheme } from '../tools/shared';
import { CompactDisclosureRow } from './CompactDisclosureRow';
import { CompactElapsed } from './CompactElapsed';
import { CompactNestedTranscript } from './CompactNestedTranscript';
import { useCompactTranscript } from './CompactTranscriptContext';
import { CompactStatusIcon } from './CompactStatusIcon';
import { SmoothText } from './SmoothText';

type ToolCallBlock = Extract<DisplayContent, { type: 'tool_call' }>;
type TaskGroupBlock = Extract<DisplayContent, { type: 'task_group' }>;

/** A subagent's nested transcript, with its earlier steps loaded as it opens when the window holds it only as context. */
function SubagentDetails({ block, ancestors }: { block: TaskGroupBlock; ancestors: readonly string[] }) {
  const earlier = useEarlierStepsLoad(block.agentId);
  useEffect(() => earlier.onOpen(), []);
  return (
    <>
      <EarlierStepsStatus state={earlier.state} onRetry={earlier.load} />
      <CompactNestedTranscript block={block} ancestors={ancestors} />
    </>
  );
}

function ToolDetails({ unit }: { unit: SourceUnit }) {
  if (unit.block.type === 'task_group') return <SubagentDetails block={unit.block} ancestors={unit.ancestors} />;
  return <ToolCardRouter toolCall={unit.block as ToolCallBlock} />;
}

/** One step (or one merged run of steps); opening it shows the same card Detailed would. */
export function CompactToolRow({
  row,
  units,
  nested,
}: {
  row: ToolRow;
  units: readonly SourceUnit[];
  nested: boolean;
}) {
  const t = useToolTheme();
  const keys = units.map((unit) =>
    disclosureKey(
      unit.rootThreadId,
      unit.ancestors,
      unit.messageId,
      `${nested ? 'detail:' : ''}tool:${unit.part.type === 'tool-call' ? unit.part.toolCallId : unit.key}`,
    ),
  );
  const trailing = (
    <>
      {row.diff ? (
        <Text style={{ color: t.text3, fontFamily: MV_MONO, fontSize: 11.5 }}>
          +{row.diff.added}/-{row.diff.removed}
        </Text>
      ) : null}
      <CompactElapsed
        timing={row.timing}
        running={row.status === 'running'}
        reportedDurationMs={row.reportedDurationMs}
      />
    </>
  );
  return (
    <CompactDisclosureRow
      memberKeys={keys}
      label={row.label}
      icon={<CompactStatusIcon status={row.status} />}
      trailing={trailing}
    >
      {units.map((unit) => (
        <ToolDetails key={unit.key} unit={unit} />
      ))}
    </CompactDisclosureRow>
  );
}

/** Rows for a run of units: calls merge when a specific summary stays meaningful, each other kind stands alone. */
export function CompactStepRows({ units, nested = false }: { units: readonly SourceUnit[]; nested?: boolean }) {
  const { pendingToolIds } = useCompactTranscript();
  const t = useToolTheme();
  const rows = useMemo(
    () =>
      buildCompactRows(
        units.map((unit) => ({ key: unit.key, part: unit.part })),
        pendingToolIds,
      ),
    [units, pendingToolIds],
  );
  const byKey = useMemo(() => new Map(units.map((unit) => [unit.key, unit])), [units]);
  return (
    <>
      {rows.map((row) => {
        if (row.type === 'tool') {
          return (
            <CompactToolRow
              key={row.keys[0]}
              row={row}
              units={row.keys.map((key) => byKey.get(key)!)}
              nested={nested}
            />
          );
        }
        if (row.type === 'reasoning') {
          return (
            <View key={row.keys[0]}>
              {row.keys.map((key) => {
                const part = byKey.get(key)!.part;
                return part.type === 'reasoning' ? (
                  <SmoothText
                    key={key}
                    text={part.text}
                    running={part.running}
                    style={{ color: t.text3, fontSize: 14, lineHeight: 20 }}
                  />
                ) : null;
              })}
            </View>
          );
        }
        return null;
      })}
    </>
  );
}
