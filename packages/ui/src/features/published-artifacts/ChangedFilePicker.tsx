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
      <Choice
        label="Changed files"
        testId="published-compare-file"
        options={changes.map((change) => ({ value: change.path, label: `${change.label} · ${change.path}` }))}
        value={path}
        onChange={onPath}
      />
    </label>
  );
}
