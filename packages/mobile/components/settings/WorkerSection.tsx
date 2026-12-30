import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { Server } from '../../store/servers';
import { MV_TAB_BAR_CLEARANCE } from '../../theme/tokens';
import { useServerStatus } from '../daemon/status';
import { NavBar } from '../ui/nav-bar';
import { Text } from '../ui/text';
import { ProviderCliGroup } from './ProviderCliGroup';
import { PushGroup } from './PushGroup';
import { RequestPreviews } from './RequestPreviews';
import { UsageGroup } from './UsageGroup';
import { WORKER_SECTIONS, type WorkerSectionId } from './WorkerSummary';
import { useFreshProviderInfo } from '../../hooks/useFreshProviderInfo';

function Controls({ server, section }: { server: Server; section: WorkerSectionId }) {
  const connected = useServerStatus()(server.id) === 'connected';
  if (section === 'push')
    return (
      <>
        <PushGroup />
        {connected && <RequestPreviews />}
      </>
    );
  if (!connected)
    return <Text className="px-5 text-mv-15 text-mv-text-2">{`Connect to ${server.label} to see this.`}</Text>;
  return section === 'usage' ? <UsageGroup /> : <ProviderCliGroup />;
}

/** One line of the worker in use, opened from its page in Settings. */
export function WorkerSection({ server, section }: { server: Server; section: WorkerSectionId }) {
  useFreshProviderInfo();
  const router = useRouter();
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back={server.label} onBackPress={() => router.back()} title={WORKER_SECTIONS[section]} />
      <ScrollView contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}>
        <Controls server={server} section={section} />
      </ScrollView>
    </View>
  );
}
