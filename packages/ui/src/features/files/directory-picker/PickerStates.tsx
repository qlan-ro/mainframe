import { StateRow } from '@/features/shared/StateRow';

interface Props {
  error: string | null;
  loading: boolean;
  /** Said when there is nothing to list. */
  empty?: string;
  retry: () => void;
}

/** What stands in for the list while there is none. */
export function PickerStates({ error, loading, empty, retry }: Props) {
  if (error)
    return (
      <div data-testid="directory-picker-error" className="px-2 py-1">
        <StateRow
          state="failed"
          message="Couldn’t open this folder"
          reason={error}
          onRetry={retry}
          testId="directory-picker-retry"
        />
      </div>
    );
  if (loading)
    return (
      <div data-testid="directory-picker-loading" className="px-2 py-1">
        <StateRow state="loading" onRetry={retry} testId="directory-picker-retry" message="Loading folders…" />
      </div>
    );
  if (!empty) return null;
  return (
    <div data-testid="directory-picker-empty" className="px-2 py-1">
      <StateRow state="empty" message={empty} />
    </div>
  );
}
