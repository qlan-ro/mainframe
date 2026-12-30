import { View, Pressable, ScrollView } from 'react-native';
import { Text } from '../../components/ui/text';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const PAGES = [
  { key: 'kit', title: 'Kit primitives', href: '/gallery/kit' as const },
  { key: 'kit-dark', title: 'Kit primitives (forced dark)', href: '/gallery/kit-dark' as const },
  { key: 'welcome-url', title: 'Welcome — URL step', href: '/gallery/welcome-url' as const },
  { key: 'welcome-err', title: 'Welcome — URL step (error)', href: '/gallery/welcome-err' as const },
  { key: 'welcome-code', title: 'Welcome — pairing code step', href: '/gallery/welcome-code' as const },
  { key: 'sessions', title: 'Sessions', href: '/gallery/sessions' as const },
  { key: 'sessions-menu', title: 'Sessions — context menu open', href: '/gallery/sessions-menu' as const },
  { key: 'sessions-dark', title: 'Sessions (forced dark)', href: '/gallery/sessions-dark' as const },
  { key: 'new-session', title: 'New session sheet', href: '/gallery/new-session' as const },
  { key: 'projects', title: 'Projects', href: '/gallery/projects' as const },
  { key: 'settings', title: 'Settings', href: '/gallery/settings' as const },
  { key: 'conn-overlay', title: 'Connection overlay', href: '/gallery/conn-overlay' as const },
  { key: 'chat-working', title: 'Chat — working transcript', href: '/gallery/chat-working' as const },
  { key: 'chat-dark', title: 'Chat — working (forced dark)', href: '/gallery/chat-dark' as const },
  { key: 'chat-attach', title: 'Chat — attachment sheet + thumbs', href: '/gallery/chat-attach' as const },
  { key: 'chat-model', title: 'Chat — model sheet open', href: '/gallery/chat-model' as const },
  { key: 'voice-live', title: 'Voice — Live states', href: '/gallery/voice?show=live' as const },
  { key: 'voice-exact', title: 'Voice — Exact states', href: '/gallery/voice?show=exact' as const },
  { key: 'voice-shared', title: 'Voice — shared bot', href: '/gallery/voice?show=shared' as const },
  { key: 'voice-offline', title: 'Voice — offline worker', href: '/gallery/voice?show=offline' as const },
  { key: 'voice-bar', title: 'Voice — bar above the tabs', href: '/gallery/voice?show=bar' as const },
  { key: 'voice-setup', title: 'Voice — first-use sheet', href: '/gallery/voice?show=setup' as const },
  { key: 'chat-perm', title: 'Chat — permission-mode sheet open', href: '/gallery/chat-perm' as const },
  { key: 'chat-slash', title: 'Chat — slash popover open', href: '/gallery/chat-slash' as const },
  { key: 'sb-preview', title: 'Sandbox — running preview', href: '/gallery/sb-preview' as const },
  { key: 'sb-console', title: 'Sandbox — console', href: '/gallery/sb-console' as const },
  { key: 'sb-launch', title: 'Sandbox — launch sheet open', href: '/gallery/sb-launch' as const },
  { key: 'sb-err', title: 'Sandbox — tunnel unavailable', href: '/gallery/sb-err' as const },
  { key: 'sb-full', title: 'Sandbox — fullscreen preview', href: '/gallery/sb-full' as const },
  {
    key: 'daemon-pill',
    title: 'Daemon — sessions home w/ server selector card',
    href: '/gallery/daemon-pill' as const,
  },
  { key: 'daemon-sheet', title: 'Daemon — switcher sheet (4 statuses)', href: '/gallery/daemon-sheet' as const },
  { key: 'daemon-menu', title: 'Daemon — switcher row menu open', href: '/gallery/daemon-menu' as const },
  { key: 'daemon-empty', title: 'Daemon — empty switcher', href: '/gallery/daemon-empty' as const },
  { key: 'daemon-add', title: 'Daemon — add worker sheet', href: '/gallery/daemon-add' as const },
  { key: 'daemon-rename', title: 'Daemon — rename sheet', href: '/gallery/daemon-rename' as const },
  { key: 'daemon-repair-sheet', title: 'Daemon — pair again sheet', href: '/gallery/daemon-repair-sheet' as const },
  { key: 'daemon-remove', title: 'Daemon — remove confirm', href: '/gallery/daemon-remove' as const },
  { key: 'daemon-unreach', title: 'Daemon — unreachable overlay', href: '/gallery/daemon-unreach' as const },
  { key: 'daemon-repair', title: 'Daemon — needs-repair overlay', href: '/gallery/daemon-repair' as const },
  { key: 'daemon-settings', title: 'Daemon — settings servers group', href: '/gallery/daemon-settings' as const },
  { key: 'daemon-dark', title: 'Daemon — switcher (forced dark)', href: '/gallery/daemon-dark' as const },
];

export default function GalleryIndex() {
  if (!__DEV__) return null;

  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView className="flex-1 bg-mv-window-bg" style={{ paddingTop: insets.top }}>
      <Text className="px-5 pb-3 pt-4 text-mv-28 font-bold text-mv-text">Gallery</Text>
      <View className="px-4">
        {PAGES.map((page) => (
          <Pressable
            key={page.key}
            testID={`gallery-index-link-${page.key}`}
            onPress={() => router.push(page.href)}
            className="mb-2 rounded-r11 border-hairline border-mv-border bg-mv-content px-4 py-3"
          >
            <Text className="text-mv-16 text-mv-text">{page.title}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}
