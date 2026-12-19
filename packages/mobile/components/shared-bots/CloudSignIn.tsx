import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { beginCloudSignIn, cloudOrigin, signOutOfCloud, useCloudAccount } from '../../lib/cloud/account';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { Btn } from '../ui/btn';
import { Group, GroupRow } from '../ui/group';
import { Text } from '../ui/text';
import { MV_MONO } from '../../theme/tokens';

const ABOUT = 'Shared bots need a Mainframe Cloud account. Personal workers stay paired without it.';

type Prompt = { code: string; url: string };

function useSignIn() {
  const [prompt, setPrompt] = useState<Prompt>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let stopped = false;
    let cancel: (() => void) | undefined;
    async function connect() {
      try {
        const login = await beginCloudSignIn();
        if (stopped) return login.cancel();
        cancel = login.cancel;
        setPrompt({ code: login.code, url: login.url });
        await login.finish();
      } catch (failure) {
        if (!stopped) setError(errorText(failure, 'Couldn’t sign in. Try again.'));
      }
    }
    void connect();
    return () => {
      stopped = true;
      cancel?.();
    };
  }, [attempt]);
  const again = () => {
    setPrompt(undefined);
    setError('');
    retry((n) => n + 1);
  };
  const open = () => prompt && Linking.openURL(prompt.url).catch(() => setError('Couldn’t open the sign-in page.'));
  return { prompt, error, again, open };
}

function SignInFlow({ close }: { close: () => void }) {
  const { prompt, error, again, open } = useSignIn();
  const status = error || (prompt ? 'Enter this code on the sign-in page. Waiting for sign-in…' : 'Requesting a code…');
  return (
    <Group header="Mainframe Cloud" footer={ABOUT} testID="cloud-sign-in">
      <View className="gap-3 px-4 py-3">
        <Text
          accessibilityRole={error ? 'alert' : undefined}
          className={`text-mv-15 ${error ? 'text-mv-red' : 'text-mv-text-2'}`}
        >
          {status}
        </Text>
        {prompt && !error && (
          <Text
            selectable
            testID="cloud-sign-in-code"
            className="text-mv-20 text-mv-text"
            style={{ fontFamily: MV_MONO }}
          >
            {prompt.code}
          </Text>
        )}
        <View className="flex-row gap-2">
          <Btn small flex testID="cloud-sign-in-cancel" onPress={close}>
            Cancel
          </Btn>
          {error ? (
            <Btn small flex kind="primary" testID="cloud-sign-in-retry" onPress={again}>
              Try again
            </Btn>
          ) : (
            <Btn small flex kind="primary" disabled={!prompt} testID="cloud-sign-in-open" onPress={() => void open()}>
              Open sign-in page
            </Btn>
          )}
        </View>
      </View>
    </Group>
  );
}

export function CloudAccount() {
  const account = useCloudAccount((s) => s.account);
  const [signingIn, setSigningIn] = useState(false);
  useEffect(() => {
    if (account) setSigningIn(false);
  }, [account]);
  if (!cloudOrigin()) return null;
  if (account)
    return (
      <Group header="Mainframe Cloud" footer={ABOUT} testID="cloud-account">
        <GroupRow label="Signed in" value={account.profile.email} testID="cloud-account-email" />
        <GroupRow label="Sign out" danger last onPress={signOutOfCloud} testID="cloud-sign-out" />
      </Group>
    );
  if (signingIn) return <SignInFlow close={() => setSigningIn(false)} />;
  return (
    <Group header="Mainframe Cloud" footer={ABOUT} testID="cloud-account">
      <GroupRow
        label="Sign in for shared bots"
        chevron
        last
        onPress={() => setSigningIn(true)}
        testID="cloud-sign-in-start"
      />
    </Group>
  );
}
