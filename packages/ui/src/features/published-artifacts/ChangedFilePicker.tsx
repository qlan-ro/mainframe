import type { FileChange } from './bundle-changes';
import { Choice } from './Fields';

interface Props {
  changes: FileChange[];
  path: string;
  onPath: (path: string) => void;
}

export function ChangedFilePicker({ changes, path, onPath }: Props) {
  return (
    <label className="flex flex-wrap items-center gap-2">
      Changed files
      <Choice data-testid="published-compare-file" value={path} onChange={(event) => onPath(event.target.value)}>
        {changes.map((change) => (
          <option key={change.path} value={change.path}>
            {change.label} · {change.path}
          </option>
        ))}
      </Choice>
    </label>
  );
}
