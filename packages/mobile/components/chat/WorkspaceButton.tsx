import { Pressable, View } from 'react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Text } from '../ui/text';

interface WorkspaceButtonProps {
  open: boolean;
  tabs: number;
  setOpen: (open: boolean) => void;
}

/** How many files the chat's Workspace has open; filled while they are what is shown. */
export function WorkspaceButton({ open, tabs, setOpen }: WorkspaceButtonProps) {
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID="chat-header-workspace"
      onPress={() => setOpen(!open)}
      accessibilityRole="button"
      accessibilityLabel={`Workspace, ${tabs} open ${tabs === 1 ? 'file' : 'files'}`}
      accessibilityState={{ expanded: open }}
      className="h-11 w-11 items-center justify-center"
    >
      <View
        className="h-5 min-w-5 items-center justify-center rounded-md px-1"
        style={{ borderWidth: 1.5, borderColor: t.accentInk, backgroundColor: open ? t.accentInk : 'transparent' }}
      >
        <Text style={{ color: open ? t.windowBg : t.accentInk, fontSize: 11, lineHeight: 14, fontWeight: '700' }}>
          {tabs}
        </Text>
      </View>
    </Pressable>
  );
}
