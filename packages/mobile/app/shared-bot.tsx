import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { SharedThread } from '../components/shared-bots/SharedThread';
import { NavBar } from '../components/ui/nav-bar';
import { Text } from '../components/ui/text';
import { useCloudAccount } from '../lib/cloud/account';
import { findSharedBot, useSharedDirectory } from '../lib/shared-bots/directory';

type Params = { projectId: string; membershipId: string; botId: string; sessionId?: string };

function Notice({ message }: { message: string }) {
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back title="Shared bot" testID="shared-bot-nav" onBackPress={() => router.back()} />
      <View className="flex-1 items-center justify-center px-6">
        <Text accessibilityRole="alert" className="text-center text-mv-16 text-mv-text">
          {message}
        </Text>
      </View>
    </View>
  );
}

export default function SharedBotScreen() {
  const { projectId, membershipId, botId, sessionId } = useLocalSearchParams<Params>();
  const account = useCloudAccount((s) => s.account);
  const projects = useSharedDirectory((s) => (s.account === account ? s.projects : undefined));
  if (!account) return <Notice message="Sign in to Mainframe Cloud from Settings to open shared bots." />;
  const found = projects && findSharedBot(projects, projectId, membershipId, botId);
  if (!found) return <Notice message="You no longer have access to this shared bot. Go back to Projects." />;
  return (
    <SharedThread
      key={JSON.stringify([account.profile.id, projectId, membershipId, botId, sessionId ?? ''])}
      account={account}
      entry={found.entry}
      bot={found.bot}
      sessionId={sessionId || undefined}
    />
  );
}
