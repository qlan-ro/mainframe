import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { InvitationCard, leaveInvitation } from '../components/cloud/InvitationCard';
import { SignInGroup } from '../components/cloud/CloudAccount';
import { Btn } from '../components/ui/btn';
import { NavBar } from '../components/ui/nav-bar';
import { Text, TextInput } from '../components/ui/text';
import { cloudOrigin, useCloudAccount } from '../lib/cloud/account';
import { findInvitationLink, setInvitationLink, useInvitationLink } from '../lib/cloud/invitation';

function PasteLink() {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const open = () => {
    const link = findInvitationLink(text);
    if (link) setInvitationLink(link);
    else setError('This isn’t a Mainframe invitation link. Copy the whole link and paste it here.');
  };
  return (
    <View className="gap-3 px-5">
      <Text className="text-mv-15 text-mv-text-2">Paste the whole link the project owner sent you.</Text>
      <TextInput
        value={text}
        onChangeText={(value) => {
          setText(value);
          setError('');
        }}
        accessibilityLabel="Invitation link"
        placeholder="mainframe://invite#…"
        autoCapitalize="none"
        autoCorrect={false}
        testID="invitation-input"
        className="min-h-11 rounded-xl border-hairline border-mv-border bg-mv-content px-3 py-2 text-mv-16 text-mv-text"
      />
      {error ? (
        <Text accessibilityRole="alert" className="text-mv-15 text-mv-red">
          {error}
        </Text>
      ) : null}
      <Btn kind="primary" disabled={!text.trim()} testID="invitation-open" onPress={open}>
        Open invitation
      </Btn>
    </View>
  );
}

function Body() {
  const link = useInvitationLink((s) => s.link);
  const account = useCloudAccount((s) => s.account);
  if (!cloudOrigin())
    return <Text className="px-5 text-mv-15 text-mv-text-2">Mainframe Cloud is unavailable in this build.</Text>;
  if (!link) return <PasteLink />;
  if (!account)
    return (
      <>
        <Text className="px-5 pb-4 text-mv-15 text-mv-text-2">
          Sign in to see who invited you and to which project.
        </Text>
        <SignInGroup />
      </>
    );
  return <InvitationCard key={link} account={account} link={link} />;
}

export default function InviteScreen() {
  return (
    <KeyboardAvoidingView className="flex-1 bg-mv-window-bg" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <NavBar back title="Invitation" testID="invite-nav" onBackPress={leaveInvitation} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 20, paddingBottom: 44 }}>
        <Body />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
