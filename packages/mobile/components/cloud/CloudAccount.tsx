import { useState } from 'react';
import { Alert } from 'react-native';
import { openScreen } from '../../lib/open-screen';
import { signOutEverywhere, signOutOfCloud, useCloudAccount, type Account } from '../../lib/cloud/account';
import { startCloudSignIn, useCloudSignIn } from '../../lib/cloud/sign-in';
import { retryAlert } from '../ui/retry-alert';
import { Group, GroupRow } from '../ui/group';
import { Text } from '../ui/text';
import { SignInFlow } from './SignInFlow';

const ABOUT = 'Shared projects need a Mainframe Cloud account. Your own workers stay paired without it.';

async function signOut() {
  await signOutOfCloud((retry) =>
    retryAlert('Signed out on this phone', 'Cloud didn’t confirm the sign-out. Check your connection.', retry),
  );
}

function useSignOutEverywhere(account: Account) {
  const [busy, setBusy] = useState(false);
  async function run() {
    if (account.signal.aborted) return;
    setBusy(true);
    try {
      await signOutEverywhere();
    } catch {
      if (!account.signal.aborted)
        retryAlert('Couldn’t sign out everywhere', 'Cloud didn’t confirm the sign-out. Check your connection.', run);
    } finally {
      setBusy(false);
    }
  }
  const ask = () =>
    Alert.alert('Sign out everywhere?', 'Every phone and computer signed in to this account is signed out.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out everywhere', style: 'destructive', onPress: () => void run() },
    ]);
  return { busy, ask };
}

function SignedIn({ account }: { account: Account }) {
  const everywhere = useSignOutEverywhere(account);
  return (
    <>
      <Group footer={ABOUT} testID="cloud-account">
        <GroupRow label="Signed in as" value={account.profile.name} testID="cloud-account-name" />
        <GroupRow
          label="Open an invitation"
          chevron
          last
          onPress={() => openScreen('/invite')}
          testID="cloud-open-invitation"
        />
      </Group>
      <Group testID="cloud-session">
        <GroupRow label="Sign out" danger onPress={() => void signOut()} testID="cloud-sign-out" />
        <GroupRow
          label={everywhere.busy ? 'Signing out everywhere…' : 'Sign out everywhere'}
          danger
          last
          onPress={everywhere.busy ? undefined : everywhere.ask}
          testID="cloud-sign-out-everywhere"
        />
      </Group>
    </>
  );
}

export function SignInGroup({ footer }: { footer?: string }) {
  const ended = useCloudAccount((s) => s.ended);
  const restoring = useCloudAccount((s) => s.restoring);
  const idle = useCloudSignIn((s) => s.status === 'idle');
  return (
    <>
      {ended && idle && (
        <Text accessibilityRole="alert" testID="cloud-session-ended" className="px-8 pb-3 text-mv-15 text-mv-text">
          Your Cloud session ended. Sign in again.
        </Text>
      )}
      <Group footer={footer} testID="cloud-account">
        {restoring ? (
          <GroupRow label="Checking your account…" last testID="cloud-restoring" />
        ) : idle ? (
          <GroupRow
            label="Sign in to Mainframe Cloud"
            chevron
            last
            onPress={() => void startCloudSignIn()}
            testID="cloud-sign-in-start"
          />
        ) : (
          <SignInFlow />
        )}
      </Group>
    </>
  );
}

export function CloudAccount() {
  const account = useCloudAccount((s) => s.account);
  return account ? <SignedIn account={account} /> : <SignInGroup footer={ABOUT} />;
}
