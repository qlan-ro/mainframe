import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import type { ViewInstance } from 'react-native';
import { FileText, PlayCircle, Archive } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { NavBar } from '../../components/ui/nav-bar';
import { Menu } from '../../components/ui/menu';
import { SessionListRow } from '../../components/sessions/SessionListRow';
import { MV_SESSIONS_VM } from '../../gallery/fixtures';
import { useFirstTap } from '../../hooks/useFirstTap';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GallerySessionsMenu() {
  useForceColorScheme('light');
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const firstTap = useFirstTap();
  const active = MV_SESSIONS_VM.slice(0, 2);
  const pinnedRef = useRef<ViewInstance>(null);
  const [anchorPageY, setAnchorPageY] = useState(0);
  const measurePinned = useCallback(() => {
    pinnedRef.current?.measureInWindow((_x, y) => setAnchorPageY(y));
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-sessions-menu" className="flex-1 bg-mv-window-bg">
      <NavBar large title="Sessions" />
      <View style={{ paddingTop: 12 }}>
        {active.map((s, i) => {
          const pinned = i === 1;
          return (
            <View key={s.id} ref={pinned ? pinnedRef : undefined} onLayout={pinned ? measurePinned : undefined}>
              <SessionListRow
                session={s}
                header={i === 0 ? 'Active' : undefined}
                groupTestID="gallery-sessions-menu-group-active"
                last={i === active.length - 1}
                onPress={() => {}}
                onLongPress={() => {}}
                onArchive={(_id, close) => close()}
                firstTap={firstTap}
              />
            </View>
          );
        })}
      </View>
      <Menu
        testID="gallery-sessions-menu-menu"
        visible
        anchorPageY={anchorPageY}
        onClose={() => {}}
        rows={[
          { label: 'Rename', icon: <FileText size={18} color={t.text3} />, onPress: () => {} },
          { label: 'Open in Sandbox', icon: <PlayCircle size={18} color={t.text3} />, onPress: () => {} },
          { label: '', sep: true },
          { label: 'Archive', danger: true, icon: <Archive size={18} color={t.red} />, onPress: () => {} },
        ]}
      />
    </View>
  );
}
