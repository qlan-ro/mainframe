import type { CompactionMetadata } from '@qlan-ro/mainframe-types';
import { CompactionLine } from './CompactionLine';
import { Hint } from '@/components/ui/hint';

const tokenFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function IdleCompactionMarker({ messageId, compaction }: { messageId: string; compaction: CompactionMetadata }) {
  const { beforeTokens, afterTokens } = compaction;
  return (
    <Hint side="top" label="Compacted before the prompt cache expired, so returning to this session is cheaper.">
      <CompactionLine data-testid={`idle-compaction-${messageId}`}>
        Compacted while idle
        {beforeTokens !== undefined && afterTokens !== undefined && (
          <span>
            {' · '}
            {tokenFormat.format(beforeTokens).toLowerCase()} → {tokenFormat.format(afterTokens).toLowerCase()} tokens
          </span>
        )}
      </CompactionLine>
    </Hint>
  );
}
