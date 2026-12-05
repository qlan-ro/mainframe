import { useMemo } from 'react';
import { View } from 'react-native';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { buildActivityGroups } from '../../../lib/compact/build-activity-groups';
import { contentUnits } from '../../../lib/compact/source-units';
import type { DisplayUnit, SourceUnit } from '../../../lib/compact/turn-types';
import { CompactUnitView } from './CompactUnitView';
import { useCompactTranscript } from './CompactTranscriptContext';

type TaskGroupBlock = Extract<DisplayContent, { type: 'task_group' }>;
const NO_IMAGES: never[] = [];
const noop = () => {};

/**
 * A subagent's steps, drawn as Compact rows like the main transcript. Disclosure keys carry the enclosing
 * subagent, so a nested call never shares its open state with another transcript's call of the same id.
 */
export function CompactNestedTranscript({ block, ancestors }: { block: TaskGroupBlock; ancestors: readonly string[] }) {
  const { chatId, pendingToolIds, running } = useCompactTranscript();
  const units = useMemo(() => {
    const scope = {
      rootThreadId: chatId,
      ancestors: [...ancestors, block.agentId],
      pendingToolIds,
      isRunning: running,
    };
    const all = contentUnits(block.agentId, block.calls, scope, running);
    return buildActivityGroups(all, pendingToolIds, true, running).map((entry): DisplayUnit => {
      if (entry.type === 'standalone') return entry.member as SourceUnit;
      const members = entry.members as readonly SourceUnit[];
      return { ...members[0]!, activity: { group: entry, members } };
    });
  }, [block, ancestors, chatId, pendingToolIds, running]);
  if (!units.length) return null;
  return (
    <View testID="mf-compact-nested" className="gap-2">
      {units.map((unit) => (
        <CompactUnitView key={unit.key} unit={unit} images={NO_IMAGES} openLightbox={noop} inset={false} />
      ))}
    </View>
  );
}
