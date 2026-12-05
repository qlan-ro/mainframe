import { Minimize2, Play, Terminal } from 'lucide-react-native';
import { TabBar, type TabBarItem } from '../ui/tab-bar';

interface SandboxTabBarProps {
  /** Fullscreen preview swaps Run for an Exit control, per mv3-sandbox. */
  fullscreen?: boolean;
  runFocused?: boolean;
  consoleFocused?: boolean;
  onOpenRun: () => void;
  onOpenConsole: () => void;
  onExitFullscreen?: () => void;
}

export function SandboxTabBar({
  fullscreen,
  runFocused,
  consoleFocused,
  onOpenRun,
  onOpenConsole,
  onExitFullscreen,
}: SandboxTabBarProps) {
  const consoleItem: TabBarItem = {
    key: 'console',
    icon: Terminal,
    label: 'Console',
    focused: !!consoleFocused,
    onPress: onOpenConsole,
  };

  const items: TabBarItem[] = fullscreen
    ? [
        consoleItem,
        {
          key: 'exit',
          icon: Minimize2,
          label: 'Exit',
          focused: false,
          onPress: () => onExitFullscreen?.(),
        },
      ]
    : [{ key: 'run', icon: Play, label: 'Run', focused: !!runFocused, onPress: onOpenRun }, consoleItem];

  return <TabBar testID="sandbox-tab-bar" items={items} />;
}
