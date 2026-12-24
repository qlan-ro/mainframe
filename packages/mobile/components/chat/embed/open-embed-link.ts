import { router } from 'expo-router';
import { Linking } from 'react-native';
import { parseArtifactLink } from '@qlan-ro/mainframe-client-core/api/artifact-link';
import { embedExternalLink } from '../../../lib/transcript-bridge';
import { showToast } from '../../../store/toast';

export function openEmbedLink(link: string, document: string, endpoint: string) {
  if (parseArtifactLink(link)) router.push({ pathname: '/artifact', params: { link } });
  const url = embedExternalLink(link, document, endpoint);
  if (url) void Linking.openURL(url).catch(() => showToast('Could not open link'));
}
