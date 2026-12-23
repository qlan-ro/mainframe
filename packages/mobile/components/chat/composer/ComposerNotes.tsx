import { Text } from '../../ui/text';
import { useTrayTheme } from '../activity/ComposerTray';
import { botMentionNote, mentionableBots } from '../../../lib/bot-mention';
import { useSharedDirectory } from '../../../lib/shared-bots/directory';
import { useStoredDraft } from '../../../store/composer-drafts';
import type { BotDirectory } from '@qlan-ro/mainframe-types';

interface Props {
  chatId: string;
  draftKey: string;
  projectId?: string;
  bots?: BotDirectory;
  notice?: string;
}

/** Above the message box: who gets and who reads what is sent, when that isn't only this chat's agent. */
export function ComposerNotes({ chatId, draftKey, projectId, bots, notice }: Props) {
  const t = useTrayTheme();
  const { text } = useStoredDraft(draftKey);
  const shared = useSharedDirectory((s) => s.projects.find(({ project }) => project.id === projectId)?.bots);
  const mention = text.includes('@') ? botMentionNote(text, mentionableBots(bots, shared ?? [], chatId)) : undefined;
  const notes = [notice, mention].filter((note) => note !== undefined);
  return notes.map((note) => (
    <Text
      key={note}
      testID="composer-note"
      accessibilityLiveRegion="polite"
      style={{ color: t.text2, fontSize: 13, paddingHorizontal: 16, paddingTop: 6 }}
    >
      {note}
    </Text>
  ));
}
