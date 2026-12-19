import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { workerLabel } from '@/features/projects/placement/worker-client';
import type { DraftLink } from './draft-links';

const HERE = 'here';

interface Props {
  activeId: string;
  links: DraftLink[];
  /** The linked worker shown, or `null` for this worker's own drafts. */
  value: string | null;
  onChange: (workerId: string | null) => void;
}

/** This worker and the personal workers linked to this project through Run on. */
export function DraftWorkerPicker({ activeId, links, value, onChange }: Props) {
  return (
    <Select value={value ?? HERE} onValueChange={(next) => onChange(next === HERE ? null : next)}>
      <SelectTrigger
        size="sm"
        aria-label="Show private drafts on"
        data-testid="artifact-library-worker"
        className="w-44"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={HERE} data-testid="artifact-library-worker-here">
          {workerLabel(activeId)}
        </SelectItem>
        {links.map((l) => (
          <SelectItem key={l.workerId} value={l.workerId} data-testid={`artifact-library-worker-${l.workerId}`}>
            {workerLabel(l.workerId)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
