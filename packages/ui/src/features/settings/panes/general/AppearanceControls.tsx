import { supportsGraphite } from '@/layout/GraphiteEffect';
import { useTheme, type ThemeMode, type UiScale } from '../../../../store/theme';
import { useUiPrefs, type FinishedWork } from '@/store/ui-prefs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

const MODES: { id: ThemeMode; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

const UI_SIZES: { id: UiScale; label: string }[] = [
  { id: 'compact', label: 'Compact' },
  { id: 'normal', label: 'Normal' },
  { id: 'large', label: 'Large' },
];

const FINISHED_WORK: { id: FinishedWork; label: string }[] = [
  { id: 'fold', label: 'Fold' },
  { id: 'open', label: 'Keep open' },
];

export function PickerRow<T extends string>({
  label,
  options,
  current,
  prefix,
  onSelect,
}: {
  label: string;
  options: { id: T; label: string }[];
  current: T;
  prefix: string;
  onSelect: (id: T) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <ToggleGroup
        type="single"
        aria-label={label}
        data-testid={`${prefix}-group`}
        variant="outline"
        size="sm"
        value={current}
        onValueChange={(v) => {
          if (v) onSelect(v as T);
        }}
      >
        {options.map((opt) => (
          <ToggleGroupItem key={opt.id} value={opt.id} data-testid={`${prefix}-${opt.id}`} className="flex-none px-3">
            {opt.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

function GraphiteSetting() {
  const graphite = useTheme((s) => s.graphite);
  const setGraphite = useTheme((s) => s.setGraphite);
  if (!supportsGraphite()) return null;
  return (
    <PickerRow
      label="Sidebar material"
      options={[
        { id: 'solid', label: 'Solid' },
        { id: 'graphite', label: 'Graphite' },
      ]}
      current={graphite ? 'graphite' : 'solid'}
      prefix="sidebar-material"
      onSelect={(v) => setGraphite(v === 'graphite')}
    />
  );
}

export function AppearanceControls() {
  const mode = useTheme((s) => s.mode);
  const uiScale = useTheme((s) => s.uiScale);
  const setMode = useTheme((s) => s.setMode);
  const setUiScale = useTheme((s) => s.setUiScale);
  const finishedWork = useUiPrefs((s) => s.finishedWork);
  const setFinishedWork = useUiPrefs((s) => s.setFinishedWork);

  return (
    <div className="flex flex-col gap-3">
      <PickerRow
        label="UI Size"
        options={UI_SIZES}
        current={uiScale}
        prefix="settings-appearance-ui-scale"
        onSelect={setUiScale}
      />
      <PickerRow label="Mode" options={MODES} current={mode} prefix="settings-appearance-mode" onSelect={setMode} />
      <GraphiteSetting />
      <PickerRow
        label="Finished work"
        options={FINISHED_WORK}
        current={finishedWork}
        prefix="settings-appearance-finished-work"
        onSelect={setFinishedWork}
      />
    </div>
  );
}
