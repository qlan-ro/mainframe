import { useMemo } from 'react';
import { activityMemberIdentity } from '../../../lib/compact/build-activity-groups';
import { activityLabel, hasRunningMember } from '../../../lib/compact/activity-label';
import { hasActivityDetail } from '../../../lib/compact/activity-details';
import { activitySummary } from '../../../lib/compact/activity-summary';
import type { ActivityGroup } from '../../../lib/compact/types';
import type { SourceUnit } from '../../../lib/compact/turn-types';
import { useStableActivityLabel } from '../../../hooks/useStableActivityLabel';
import { CompactDisclosureRow } from './CompactDisclosureRow';
import { CompactStatusIcon } from './CompactStatusIcon';
import { CompactStepRows } from './CompactToolRow';
import { useCompactTranscript } from './CompactTranscriptContext';

/** The members that have something to show, in runs of one message: rows never merge across messages. */
function detailRuns(members: readonly SourceUnit[], pending: ReadonlySet<string>): SourceUnit[][] {
  const runs: SourceUnit[][] = [];
  for (const member of members) {
    if (!hasActivityDetail(member.part, pending)) continue;
    const last = runs[runs.length - 1];
    if (last?.[0]!.messageId === member.messageId) last.push(member);
    else runs.push([member]);
  }
  return runs;
}

/**
 * A run of routine activity as one line. While it runs the line names what is running now ("Running tests",
 * or "Thinking" between calls, and the call a running child makes); once done it summarises ("Read files, ran
 * commands"). Opening it lists the steps.
 */
export function CompactActivityGroup({ group, members }: { group: ActivityGroup; members: readonly SourceUnit[] }) {
  const { pendingToolIds } = useCompactTranscript();
  // A running member keeps the header live even when the group is not the turn's open tail.
  const active = group.active || hasRunningMember(group, pendingToolIds);
  const candidate = active
    ? activityLabel(group, pendingToolIds)
    : { identity: 'completed', text: activitySummary(group.members) };
  const label = useStableActivityLabel(candidate, active);
  const runs = useMemo(() => detailRuns(members, pendingToolIds), [members, pendingToolIds]);
  return (
    <CompactDisclosureRow
      memberKeys={group.members.map(activityMemberIdentity)}
      label={label}
      expandable={runs.length > 0}
      icon={<CompactStatusIcon status={active ? 'active' : 'completed'} />}
    >
      {runs.map((run) => (
        <CompactStepRows key={run[0]!.key} units={run} nested />
      ))}
    </CompactDisclosureRow>
  );
}
