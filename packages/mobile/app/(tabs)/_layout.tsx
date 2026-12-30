import { useSeenFailures } from '../../store/seen-failures';
import { useChatsStore } from '../../store/chats';
import { useServersStore } from '../../store/servers';
import { useArchiving, withoutArchiving } from '../../lib/idle-archive';
import { listedMobileSessions, needsAttention } from '../../lib/session-list';

import { Tabs, TabSlot, TabList, TabTrigger, useTabTrigger } from 'expo-router/ui';
import { MessageSquare, FolderOpen, Settings, type LucideIcon } from 'lucide-react-native';
import { unfoldTabs, useTabScroll, type TabKey } from '../../store/tab-scroll';
import { TabBar } from '../../components/ui/tab-bar';

function AppTabBar() {
  const seen = useSeenFailures();
  const server = useServersStore((s) => s.activeId);
  const archiving = useArchiving();
  const count = useChatsStore(
    (s) =>
      listedMobileSessions(withoutArchiving(s.chats, server, archiving), s.listedAutomationIds, seen).filter(
        needsAttention,
      ).length,
  );
  const sessions = useTabTrigger({ name: 'sessions' });
  const projects = useTabTrigger({ name: 'projects' });
  const settings = useTabTrigger({ name: 'settings' });

  const { folded, toTop } = useTabScroll();
  const triggers = { sessions, projects, settings };
  const item = (key: TabKey, icon: LucideIcon, label: string) => {
    const { triggerProps, switchTab } = triggers[key];
    const press = () => (triggerProps.isFocused ? toTop[key]?.() : switchTab(key, {}));
    return { key, icon, label, focused: triggerProps.isFocused, onPress: press };
  };

  return (
    <TabBar
      testID="app-tab-bar"
      folded={folded}
      onUnfold={unfoldTabs}
      items={[
        item('sessions', MessageSquare, count ? 'Sessions · ' + count : 'Sessions'),
        item('projects', FolderOpen, 'Projects'),
        item('settings', Settings, 'Settings'),
      ]}
    />
  );
}

export default function TabLayout() {
  return (
    <Tabs>
      <TabSlot />
      <TabList style={{ display: 'none' }}>
        <TabTrigger name="sessions" href="/(tabs)/sessions" />
        <TabTrigger name="projects" href="/(tabs)/projects" />
        <TabTrigger name="settings" href="/(tabs)/settings" />
      </TabList>
      <AppTabBar />
    </Tabs>
  );
}
