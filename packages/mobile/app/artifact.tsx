import { useLocalSearchParams } from 'expo-router';
import { ConversationNotice } from '../components/conversations/ConversationNotice';
import { copyText } from '../lib/copy';

/** Where a link to a shared artifact leads, from a chat or from another app. */
export default function ArtifactScreen() {
  const { link } = useLocalSearchParams<{ link: string }>();
  return (
    <ConversationNotice
      title="Shared artifact"
      message="Shared artifacts can’t be opened on the phone yet. Open this link in Mainframe on your computer."
      action="Copy link"
      onAction={() => void copyText(link, 'Link copied')}
    />
  );
}
