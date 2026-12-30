import { Fragment } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { router } from 'expo-router';
import { useUniwind } from 'uniwind';
import type { Worker } from '../../hooks/useWorkers';
import { closeWorkerPage } from '../../hooks/useLostWorker';
import type { WorkerListing } from '../../lib/worker-projects';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { activate } from '../settings/WorkerPage';
import { ServerChip } from '../ui/chips';
import { Divider, Group } from '../ui/group';
import { Spin } from '../ui/spin';
import { Text } from '../ui/text';

const sessions = (count: number) => (count === 1 ? '1 session' : `${count} sessions`);

/** What waits or runs there, across its sessions and bots. */
function standing({ sessions: listed, bots }: WorkerListing): { needs: number; working: number } {
  const byChat = new Map([...Object.values(bots).flat(), ...listed].map(({ chatId, status }) => [chatId, status]));
  const count = (wanted: string) => [...byChat.values()].filter((status) => status === wanted).length;
  return { needs: count('needs-you'), working: count('running') };
}

function Standing({ listing }: { listing: WorkerListing }) {
  const { needs, working } = standing(listing);
  if (needs)
    return (
      <View className="flex-row items-center gap-1.5">
        <View className="size-[7px] rounded-full bg-mv-amber" />
        <Text className="text-mv-14 font-semibold text-mv-amber">
          {`${sessions(needs)} ${needs === 1 ? 'needs' : 'need'} you`}
        </Text>
      </View>
    );
  if (working)
    return (
      <View className="flex-row items-center gap-1.5">
        <Spin size={11} />
        <Text className="text-mv-14 text-mv-text-2">{`${sessions(working)} working`}</Text>
      </View>
    );
  return <Text className="text-mv-14 text-mv-text-3">Nothing waits there</Text>;
}

function openWorker(id: string) {
  closeWorkerPage();
  activate(id);
  if (router.canDismiss()) router.dismissAll();
  router.navigate('/(tabs)/sessions');
}

/** The paired workers that answer now, each a tap from its sessions. */
export function OtherWorkers({ workers }: { workers: Worker[] }) {
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  if (!workers.length) return null;
  return (
    <View className="mt-7 w-full">
      <Group testID="daemon-overlays-others" header="Go on with">
        {workers.map(({ server, listing }, index) => (
          <Fragment key={server.id}>
            {index > 0 && <Divider inset={66} />}
            <Pressable
              testID={`daemon-overlays-open-${server.id}`}
              accessibilityRole="button"
              accessibilityHint="Opens its sessions"
              onPress={() => openWorker(server.id)}
              className="min-h-[65px] flex-row items-center gap-3 px-4 py-2.5"
            >
              <ServerChip d={server} size={38} />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text numberOfLines={1} className="text-mv-16 font-semibold text-mv-text">
                  {server.label}
                </Text>
                {listing && <Standing listing={listing} />}
              </View>
              <ChevronRight size={16} color={t.text3} />
            </Pressable>
          </Fragment>
        ))}
      </Group>
    </View>
  );
}
