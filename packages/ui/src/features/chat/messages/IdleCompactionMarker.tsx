import { LayersIcon } from 'lucide-react';
import type { CompactionMetadata } from '@qlan-ro/mainframe-types';
import { Checkpoint } from './Checkpoint';
import { Hint } from '@/components/ui/hint';

const tokenFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function IdleCompactionMarker({ messageId, compaction }: { messageId: string; compaction: CompactionMetadata }) {
  const { beforeTokens, afterTokens } = compaction;
  return (
    <Hint side="top" label="Compacted before the prompt cache expired, so returning to this chat is cheaper.">
      <Checkpoint icon={<LayersIcon />} data-testid={`idle-compaction-${messageId}`} className="my-2 select-none">
        Compacted while idle
        {beforeTokens !== undefined && afterTokens !== undefined && (
          <span className="text-muted-foreground/60">
            {' · '}
            {tokenFormat.format(beforeTokens).toLowerCase()} → {tokenFormat.format(afterTokens).toLowerCase()} tokens
          </span>
        )}
      </Checkpoint>
    </Hint>
  );
}
