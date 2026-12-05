import { View } from 'react-native';
import { Text } from '../../components/ui/text';
import { BlurView } from 'expo-blur';
import { useColorScheme } from 'nativewind';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { MV_DAEMONS_SEED, MV_SESSIONS_VM, useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';
import { MV_LIGHT } from '../../theme/tokens';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

/**
 * `Alert.alert` can't render deterministically for a static screenshot, so this
 * rebuilds `VRemoveConfirm`'s styled confirm dialog directly (mirroring the copy
 * `RemoveConfirm.confirmRemoveServer` passes to `Alert.alert`) rather than firing
 * the native alert.
 */
export default function GalleryDaemonRemove() {
  useForceColorScheme('light');
  useSeedServers();
  const { colorScheme } = useColorScheme();
  const target = MV_DAEMONS_SEED[3]!;

  if (!__DEV__) return null;

  return (
    <View testID="gallery-daemon-remove" className="flex-1 bg-mv-window-bg">
      <View style={{ flex: 1, opacity: 0.5 }} pointerEvents="none">
        <SessionsHome
          testID="gallery-daemon-remove-sessions"
          activeSessions={MV_SESSIONS_VM.slice(0, 2)}
          recentSessions={MV_SESSIONS_VM.slice(2)}
          projectFilters={PROJECT_FILTERS}
          activeFilter="All"
          onFilterChange={() => {}}
          search=""
          onSearchChange={() => {}}
          refreshing={false}
          onRefresh={() => {}}
          onSessionPress={() => {}}
          onArchive={(_id, close) => close()}
          onOpenSandbox={() => {}}
          onNewSession={() => {}}
          canCreate
        />
      </View>
      <View
        style={{ position: 'absolute', inset: 0, backgroundColor: MV_LIGHT.scrim }}
        className="items-center justify-center px-10"
      >
        <View style={{ width: '100%', maxWidth: 300, borderRadius: 20, overflow: 'hidden' }} className="bg-mv-pop-bg">
          <BlurView intensity={30} tint={colorScheme === 'dark' ? 'dark' : 'light'}>
            <View className="px-[22px] pb-[18px] pt-[22px]">
              <Text className="text-center text-[17px] font-bold text-mv-text">Remove {target.label}?</Text>
              <Text className="mt-[7px] text-center text-[13px] leading-[18px] text-mv-text-2">
                This deletes the entry and erases its token from the keychain. The server keeps running — you can pair
                it again later.
              </Text>
            </View>
            <View className="flex-row border-t-hairline border-mv-border">
              <View className="flex-1 items-center border-r-hairline border-mv-border py-[13px]">
                <Text className="text-[17px] text-mv-accent">Cancel</Text>
              </View>
              <View className="flex-1 items-center py-[13px]">
                <Text className="text-[17px] font-semibold text-mv-red">Remove</Text>
              </View>
            </View>
          </BlurView>
        </View>
      </View>
    </View>
  );
}
