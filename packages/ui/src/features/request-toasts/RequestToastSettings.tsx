import { gateKinds, type GateKind } from './request-model';
import { useRequestToastPreferences } from './request-toast-preferences';

export function RequestToastSettings() {
  const { enabled, setEnabled } = useRequestToastPreferences();
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">In-app requests</legend>
      {(Object.keys(gateKinds) as GateKind[]).map((kind) => (
        <label key={kind} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {gateKinds[kind]}
          <select
            className="rounded-md border bg-background px-2 py-1 text-sm focus-visible:focus-line"
            data-testid={`settings-request-toast-${kind}`}
            value={enabled[kind] === true ? 'toast' : 'session'}
            onChange={(event) => setEnabled(kind, event.target.value === 'toast')}
          >
            <option value="session">In the session only</option>
            <option value="toast">Also as a toast</option>
          </select>
        </label>
      ))}
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <span>Worktree Switch</span>
        <span className="text-muted-foreground">Also as a toast</span>
      </div>
    </fieldset>
  );
}
