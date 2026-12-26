import { supportsGraphite } from '@/layout/GraphiteEffect';
import { useTheme, type ThemeMode, type UiScale } from '../../../../store/theme';
import { useChatTextSetting } from '@/features/shared/chat-text';
import { useUiPrefs, type FinishedWork } from '@/store/ui-prefs';
import { PickerRow } from '../shared/PickerRow';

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

function GraphiteSetting() {
  const graphite = useTheme((s) => s.graphite);
  const setGraphite = useTheme((s) => s.setGraphite);
  if (!supportsGraphite()) return null;
  return (
    <PickerRow
      label="Sidebar material"
      description="Graphite lets the desktop show through the sidebar."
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

  const chatText = useChatTextSetting();

  return (
    <div className="flex flex-col">
      <PickerRow
        label="UI size"
        description="Scales text and controls across the app."
        options={UI_SIZES}
        current={uiScale}
        prefix="settings-appearance-ui-scale"
        onSelect={setUiScale}
      />
      <PickerRow {...chatText} />
      <PickerRow
        label="Mode"
        description="System follows the light or dark setting of your computer."
        options={MODES}
        current={mode}
        prefix="settings-appearance-mode"
        onSelect={setMode}
      />
      <GraphiteSetting />
      <PickerRow
        label="Finished work"
        description="Fold hides the steps of a finished turn behind one line."
        options={FINISHED_WORK}
        current={finishedWork}
        prefix="settings-appearance-finished-work"
        onSelect={setFinishedWork}
      />
    </div>
  );
}
