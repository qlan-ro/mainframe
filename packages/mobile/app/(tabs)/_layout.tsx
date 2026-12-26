import { useSeenFailures } from '../../store/seen-failures';
import { useChatsStore } from '../../store/chats';
import { useServersStore } from '../../store/servers';
import { useArchiving, withoutArchiving } from '../../lib/idle-archive';
import { listedMobileSessions, needsAttention } from '../../lib/session-list';

import { Tabs, TabSlot, TabList, TabTrigger, useTabTrigger } from 'expo-router/ui';
import { MessageSquare, FolderOpen, Settings } from 'lucide-react-native';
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

  return (
    <TabBar
      testID="app-tab-bar"
      items={[
        {
          key: 'sessions',
          icon: MessageSquare,
          label: count ? 'Sessions · ' + count : 'Sessions',
          focused: sessions.triggerProps.isFocused,
          onPress: () => sessions.switchTab('sessions', {}),
        },
        {
          key: 'projects',
          icon: FolderOpen,
          label: 'Projects',
          focused: projects.triggerProps.isFocused,
          onPress: () => projects.switchTab('projects', {}),
        },
        {
          key: 'settings',
          icon: Settings,
          label: 'Settings',
          focused: settings.triggerProps.isFocused,
          onPress: () => settings.switchTab('settings', {}),
        },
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
