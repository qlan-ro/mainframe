import { useEffect, useState } from 'react';
import { Text } from '../../ui/text';
import { MV_MONO } from '../../../theme/tokens';
import { compactElapsedMs, compactElapsedTicks, formatCompactElapsed } from '../../../lib/compact/compact-timing';
import type { ToolCallTiming } from '../../../lib/compact/types';
import { useToolTheme } from '../tools/shared';

interface Props {
  timing?: ToolCallTiming;
  running: boolean;
  reportedDurationMs?: number;
}

/**
 * A step's elapsed time from the timing the daemon supplied, never from when the row mounted. It ticks
 * once a second while the step runs and stops at completion. No timing, no number.
 */
export function CompactElapsed({ timing, running, reportedDurationMs }: Props) {
  const t = useToolTheme();
  const [now, setNow] = useState(() => Date.now());
  const ticking = compactElapsedTicks(timing, running, now);
  useEffect(() => {
    if (!ticking) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [ticking]);
  const elapsed = compactElapsedMs(timing, running, now, reportedDurationMs);
  if (elapsed === undefined) return null;
  return (
    <Text
      testID="mf-compact-elapsed"
      accessibilityLiveRegion="none"
      importantForAccessibility="no"
      style={{ color: t.text3, fontFamily: MV_MONO, fontSize: 11.5, fontVariant: ['tabular-nums'] }}
    >
      {formatCompactElapsed(elapsed)}
    </Text>
  );
}
