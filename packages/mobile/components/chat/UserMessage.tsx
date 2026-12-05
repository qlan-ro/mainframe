import { useState } from 'react';
import { Alert, View, Image, Pressable, TouchableOpacity } from 'react-native';
import { Text } from '../ui/text';
import { useColorScheme } from 'nativewind';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { MV_LIGHT, MV_DARK, MV_GRADIENTS, MV_MONO } from '../../theme/tokens';
import { Spin } from '../ui/spin';
import { copyQueuedDraft, type QueuedDraft } from './composer/queued-draft';
import { confirmQueuedMessage, editQueuedMessage } from '../../lib/api';
import { QueueAction } from './composer/QueueAction';
import { ImageLightbox } from './ImageLightbox';

interface UserMessageProps {
  content: DisplayContent[];
  isQueued?: boolean;
  pauseReason?: string;
  delivery?: string;
  blocked?: boolean;
  chatId?: string;
  messageId?: string;
  attachmentIds?: string[];
  onCopyQueued?: (draft: QueuedDraft) => void;
  onEditQueued?: (text: string) => void;
  onCancelQueued?: () => void;
}

const MAX_WIDTH = 290;

export function UserMessage({
  content,
  isQueued,
  pauseReason,
  delivery,
  blocked,
  chatId,
  messageId,
  attachmentIds,
  onCopyQueued,
  onEditQueued,
  onCancelQueued,
}: UserMessageProps) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const { colorScheme } = useColorScheme();
  const scheme = colorScheme === 'dark' ? 'dark' : 'light';
  const t = scheme === 'dark' ? MV_DARK : MV_LIGHT;

  const textContent = content
    .filter((c): c is Extract<DisplayContent, { type: 'text' }> => c.type === 'text')
    .map((c) => c.text)
    .join('\n');

  const images = content.filter((c): c is Extract<DisplayContent, { type: 'image' }> => c.type === 'image');

  const uncertain = delivery === 'unconfirmed';
  const rejected = delivery === 'rejected';
  const reportFailure = () => Alert.alert('Could not update the queue');
  const status = uncertain
    ? 'Uncertain'
    : rejected
      ? 'Not sent · The agent refused it'
      : blocked
        ? 'Waiting on the message above'
        : pauseReason
          ? `Paused · ${pauseReason}`
          : 'Queued · sends after the current run';

  return (
    <View className="px-4" style={{ alignItems: 'flex-end' }}>
      {isQueued && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
          {!pauseReason && !delivery && !blocked && <Spin size={9} color={t.amber} />}
          <Text style={{ color: t.text3, fontFamily: MV_MONO, fontSize: 10 }}>{status}</Text>
        </View>
      )}

      {textContent.length > 0 && (
        <View
          testID="user-message-bubble"
          style={{
            maxWidth: MAX_WIDTH,
            // Colour fallback first: the gradient prop is still experimental in RN 0.83.
            backgroundColor: MV_GRADIENTS[scheme].umCard[0],
            experimental_backgroundImage: `linear-gradient(180deg, ${MV_GRADIENTS[scheme].umCard[0]} 0%, ${MV_GRADIENTS[scheme].umCard[1]} 100%)`,
            borderWidth: isQueued ? 1 : 0.5,
            borderColor: isQueued ? t.umDash : t.umEdge,
            borderStyle: isQueued ? 'dashed' : 'solid',
            borderRadius: 13,
            paddingVertical: 10,
            paddingHorizontal: 15,
            shadowColor: 'rgb(30,50,120)',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.05,
            shadowRadius: 2,
            opacity: isQueued ? 0.6 : 1,
          }}
        >
          <ReadMoreText text={textContent} ink={t.umInk} accent={t.accent} />
        </View>
      )}

      {images.length > 0 && (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: 6,
            marginTop: textContent ? 6 : 0,
            maxWidth: MAX_WIDTH,
          }}
        >
          {images.map((img, idx) => (
            <Pressable key={idx} onPress={() => setLightboxIndex(idx)}>
              <Image
                source={{ uri: `data:${img.mediaType};base64,${img.data}` }}
                style={{
                  width: images.length === 1 ? 120 : 72,
                  height: images.length === 1 ? 120 : 72,
                  borderRadius: 10,
                  backgroundColor: t.chipBg,
                }}
                resizeMode="cover"
              />
            </Pressable>
          ))}
        </View>
      )}

      {isQueued && (
        <>
          {uncertain && <Text style={{ color: t.text2 }}>Not confirmed by the agent. It may have been received.</Text>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
            {uncertain && chatId && messageId && (
              <>
                <QueueAction
                  label="Mark as sent"
                  onPress={() => {
                    void confirmQueuedMessage(chatId, messageId).catch(reportFailure);
                  }}
                />
                {onCopyQueued && (
                  <QueueAction
                    label="Copy to composer"
                    onPress={() => {
                      void copyQueuedDraft(chatId, textContent, attachmentIds ?? [])
                        .then(({ failed, ...draft }) => {
                          onCopyQueued(draft);
                          const reminder =
                            'Copied to the composer. Mark the queued message as sent or remove it, then send the copy.';
                          Alert.alert(reminder, failed.length ? `Could not copy: ${failed.join(', ')}` : undefined);
                        })
                        .catch(reportFailure);
                    }}
                  />
                )}
              </>
            )}
            {rejected && chatId && messageId && (
              <QueueAction
                label="Retry"
                onPress={() => {
                  void editQueuedMessage(chatId, messageId, textContent).catch(reportFailure);
                }}
              />
            )}
            {!delivery && onEditQueued && (
              <QueueAction label="Edit" testID="user-message-edit-queued" onPress={() => onEditQueued(textContent)} />
            )}
            {onCancelQueued && (
              <QueueAction label="Remove" testID="user-message-cancel-queued" onPress={onCancelQueued} />
            )}
          </View>
        </>
      )}

      {lightboxIndex !== null && (
        <ImageLightbox images={images} initialIndex={lightboxIndex} visible onClose={() => setLightboxIndex(null)} />
      )}
    </View>
  );
}

const READ_MORE_THRESHOLD = 600;

function ReadMoreText({ text, ink, accent }: { text: string; ink: string; accent: string }) {
  const [expanded, setExpanded] = useState(false);
  const needsToggle = text.length > READ_MORE_THRESHOLD;
  const collapsed = needsToggle && !expanded;

  return (
    <>
      <Text
        selectable
        style={{ color: ink, fontSize: 15, lineHeight: 21, letterSpacing: -0.1 }}
        numberOfLines={collapsed ? 6 : undefined}
      >
        {text}
      </Text>
      {needsToggle && (
        <TouchableOpacity
          testID="user-message-read-more"
          onPress={() => setExpanded((e) => !e)}
          accessibilityLabel={expanded ? 'Show less' : 'Read more'}
          style={{ paddingTop: 4 }}
        >
          <Text style={{ color: accent, fontSize: 13, fontWeight: '600' }}>{expanded ? 'Show less' : 'Read more'}</Text>
        </TouchableOpacity>
      )}
    </>
  );
}
