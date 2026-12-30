import { supportsGraphite } from '@/layout/GraphiteEffect';
import { useTheme, type ThemeMode, type UiScale } from '../../../../store/theme';
import { useChatTextSetting } from '@/features/shared/chat-text';
import { PickerRow } from '../shared/PickerRow';

const MODES: { id: ThemeMode; label: string; description: string }[] = [
  { id: 'system', label: 'System', description: 'Follows the light or dark setting of your computer.' },
  { id: 'light', label: 'Light', description: 'Always light, whatever your computer uses.' },
  { id: 'dark', label: 'Dark', description: 'Always dark, whatever your computer uses.' },
];

const UI_SIZES: { id: UiScale; label: string; description: string }[] = [
  { id: 'compact', label: 'Compact', description: 'Smaller text and controls, so more fits on screen.' },
  { id: 'normal', label: 'Normal', description: 'The usual size of text and controls.' },
  { id: 'large', label: 'Large', description: 'Bigger text and controls, easier to read.' },
];

function GraphiteSetting() {
  const graphite = useTheme((s) => s.graphite);
  const setGraphite = useTheme((s) => s.setGraphite);
  if (!supportsGraphite()) return null;
  return (
    <PickerRow
      label="Sidebar material"
      options={[
        { id: 'solid', label: 'Solid', description: 'The sidebar has one plain colour.' },
        { id: 'graphite', label: 'Graphite', description: 'The desktop shows through the sidebar.' },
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
  const chatText = useChatTextSetting();
  return (
    <div className="flex flex-col">
      <PickerRow
        label="UI size"
        options={UI_SIZES}
        current={uiScale}
        prefix="settings-appearance-ui-scale"
        onSelect={setUiScale}
      />
      <PickerRow {...chatText} />
      <PickerRow label="Mode" options={MODES} current={mode} prefix="settings-appearance-mode" onSelect={setMode} />
      <GraphiteSetting />
    </div>
  );
}
