import { useReplyPlaceholder } from '../conversations/OpenedConversation';
import { useComposerImages } from './composer/useComposerImages';
import { ApiRequestError } from '../../lib/api';
import { UnconfirmedSend } from '../../lib/unconfirmed-send';
import { memo, useState, useRef, useCallback, useEffect } from 'react';
import { Alert, View, Keyboard } from 'react-native';
import { TextInput, type TextInputHandle } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, MV_SHADOWS, hexAlpha } from '../../theme/tokens';
import { AttachmentSheet } from './AttachmentSheet';
import { KeyboardDock } from './KeyboardDock';
import { ImageLightbox } from './ImageLightbox';
import { ContextPickerList } from './ContextPickerList';
import type { QueuedDraft } from './composer/queued-draft';
import { AttachmentThumbs } from './composer/AttachmentThumbs';
import { EditingBanner } from './composer/EditingBanner';
import { QuotePill } from './composer/QuotePill';
import { ComposerToolbar } from './composer/ComposerToolbar';
import { ComposerSheets, type ComposerSheetView } from './composer/ComposerSheets';
import { useKeyboardUp } from '../../hooks/useKeyboardUp';
import { useComposerDraft } from './composer/useComposerDraft';
import { useComposerConfig } from './composer/useComposerConfig';
import { PasteInputWrapper } from './composer/PasteInputWrapper';
import { useContextPicker } from '../../hooks/useContextPicker';
import type { PickerItem } from '../../hooks/useContextPicker';
import { clearSentDraft, isDraftSending, setDraftSending, useDraftSending } from '../../store/composer-drafts';
import { useComposerQuoteStore } from '../../store/composer-quote';
import { formatQuotedMessage } from '../../lib/message-text';
import type { VoiceSubject } from '../../lib/voice/voice-session';
import { VoiceSlot } from '../voice/VoiceSlot';

export interface SelectedImage {
  uri: string;
  base64: string;
  mediaType: string;
  name: string;
}

const cardShadowOpacity = { light: 0.05, dark: 0.25 };

interface ComposerProps {
  /** A slash command goes as typed: the server runs one named at the start of the text. */
  onSend: (text: string, images: SelectedImage[], steer?: boolean) => void | Promise<void>;
  shared?: boolean;
  canSteer?: boolean;
  contextPercent?: number;
  hasMessages?: boolean;
  queuedCount?: number;
  sendDisabled?: boolean;
  chatId: string;
  /** Where the unsent text and images are kept: `composerDraftKey`. */
  draftKey: string;
  projectId?: string;
  projectPath?: string;
  adapterId?: string;
  copiedDraft?: QueuedDraft | null;
  onCopiedDraftConsumed?: () => void;
  prefillText?: string | null;
  onPrefillConsumed?: () => void;
  isEditing?: boolean;
  /** Ends the edit: on cancel, and once a save is confirmed while that edit is untouched. */
  onEndEdit?: () => void;
  /** A turn is running: an empty composer's send slot, or one whose send is pending, becomes Stop. */
  isWorking?: boolean;
  /** Stop was tapped and the run has not settled yet. */
  isStopping?: boolean;
  onStop?: () => void;
  /** Offers voice in this conversation. */
  voice?: VoiceSubject;
}

export const Composer = memo(function Composer({
  onSend,
  shared,
  canSteer,
  contextPercent,
  hasMessages,
  queuedCount,
  sendDisabled,
  chatId,
  draftKey,
  projectId,
  projectPath,
  adapterId,
  copiedDraft,
  onCopiedDraftConsumed,
  prefillText,
  onPrefillConsumed,
  isEditing,
  onEndEdit,
  isWorking,
  isStopping,
  onStop,
  voice,
}: ComposerProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const shadow = MV_SHADOWS[t.name];

  const [focused, setFocused] = useState(false);
  const replyPlaceholder = useReplyPlaceholder();
  const [sheetVisible, setSheetVisible] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [activeSheet, setActiveSheet] = useState<ComposerSheetView | null>(null);
  const savingEdit = useRef(false);
  const [saving, setSaving] = useState(false);
  const sending = useDraftSending(draftKey);
  const inputRef = useRef<TextInputHandle>(null);
  const insets = useSafeAreaInsets();
  // The keyboard dock pads by the full keyboard height, which already covers the
  // home indicator — keeping the safe-area inset too would float the bar above the keys.
  const keyboardUp = useKeyboardUp();

  const config = useComposerConfig(chatId, { queuedCount: queuedCount ?? 0, running: Boolean(isWorking), hasMessages });

  const focusInput = useCallback(() => inputRef.current?.focus(), []);
  const edit = useComposerDraft(draftKey, {
    isEditing: Boolean(isEditing),
    prefillText,
    onPrefillConsumed,
    copiedDraft,
    onCopiedDraftConsumed,
    focus: focusInput,
  });
  const { text, images, setText, setImages } = edit;
  const { handlePaste, pickFromLibrary, openCamera, removeImage } = useComposerImages(setImages);

  const quote = useComposerQuoteStore((s) => s.quote);
  const clearQuote = useComposerQuoteStore((s) => s.clearQuote);

  // A pending quote belongs to the transcript it was picked from.
  useEffect(() => () => clearQuote(), [chatId, clearQuote]);

  const hasContent = text.trim().length > 0 || images.length > 0 || quote !== null;

  const picker = useContextPicker({ text, chatId, projectId, projectPath, adapterId });

  const handleSelectItem = useCallback((item: PickerItem) => setText(picker.selectItem(item)), [picker, setText]);

  const pickFiles = useCallback(() => {
    // No document-picker dependency wired up yet — placeholder to match the attach sheet's 3-tile layout.
    console.warn('[Composer] file attachment is not implemented yet');
  }, []);

  const handleSend = async (steer?: boolean) => {
    if (!hasContent || sendDisabled || savingEdit.current || isDraftSending(draftKey)) return;
    const pending = (out: boolean) => {
      if (!isEditing) return setDraftSending(draftKey, out);
      savingEdit.current = out;
      setSaving(out);
    };
    pending(true);
    const trimmed = text.trim();
    const mark = edit.mark();

    try {
      const content = picker.expandSessionReferences(formatQuotedMessage(quote, trimmed));
      if (steer) await onSend(content, images, true);
      else await onSend(content, images);
      if (isEditing && !edit.isUntouched(mark)) return;
      if (isEditing) onEndEdit?.();
      else clearSentDraft(draftKey, { text, images });
      if (useComposerQuoteStore.getState().quote === quote) clearQuote();
    } catch (error) {
      if (
        isEditing &&
        error instanceof ApiRequestError &&
        error.status === 409 &&
        error.code === 'queued_message_gone'
      ) {
        if (!edit.isOpen(mark)) return void Alert.alert('This message was already sent.');
        edit.keepEdit();
        onEndEdit?.();
        Alert.alert('This message was already sent. Your edit is still in the composer.');
        return;
      }
      Alert.alert(
        error instanceof UnconfirmedSend ? 'Not confirmed' : isEditing ? 'Queued edit failed' : 'Send failed',
        error instanceof Error ? error.message : 'Try again.',
      );
    } finally {
      pending(false);
    }
  };

  const openConfigSheet = useCallback((view: ComposerSheetView) => {
    Keyboard.dismiss();
    setActiveSheet(view);
  }, []);

  return (
    <>
      {picker.isOpen && <ContextPickerList items={picker.items} onSelect={handleSelectItem} />}

      <KeyboardDock>
        <View
          style={{
            paddingHorizontal: shared ? 8 : 12,
            paddingTop: 6,
            paddingBottom: keyboardUp ? 10 : Math.max(insets.bottom, 10),
          }}
        >
          <View
            style={{
              borderRadius: shared ? 16 : 18,
              backgroundColor: t.card,
              borderWidth: shared ? 1 : 0.5,
              borderColor: isEditing ? hexAlpha(t.amber, 0.67) : shared && focused ? hexAlpha(t.text, 0.28) : t.borderH,
              shadowColor: shadow.shadowColor,
              shadowOffset: { width: 0, height: shared ? 3 : 8 },
              shadowOpacity: shared ? cardShadowOpacity[t.name] : shadow.shadowOpacity * 0.5,
              shadowRadius: shared ? 5 : 22,
            }}
          >
            {voice && <VoiceSlot subject={voice} />}
            {isEditing ? <EditingBanner onCancel={() => onEndEdit?.()} /> : null}

            {quote ? <QuotePill quote={quote} onDismiss={clearQuote} /> : null}

            {images.length > 0 ? (
              <AttachmentThumbs images={images} onPreview={setPreviewIndex} onRemove={removeImage} />
            ) : null}

            <View style={{ paddingHorizontal: 16, paddingTop: shared ? 8 : 11, paddingBottom: shared ? 0 : 7 }}>
              <PasteInputWrapper onPaste={handlePaste}>
                <TextInput
                  ref={inputRef}
                  testID="composer-input"
                  keyboardAppearance={t.name}
                  style={{
                    fontSize: shared ? 17 : 16,
                    lineHeight: 22,
                    minHeight: 22,
                    maxHeight: shared ? 132 : 110,
                    paddingTop: shared ? 0 : 3,
                    paddingBottom: shared ? 0 : 5,
                    color: t.text,
                    textAlignVertical: 'top',
                  }}
                  placeholder={quote ? 'Add a message…' : replyPlaceholder}
                  placeholderTextColor={t.text4}
                  value={text}
                  onChangeText={setText}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  editable
                  multiline
                />
              </PasteInputWrapper>
            </View>

            {!shared && <View className="h-hairline bg-mv-hairline" style={{ marginHorizontal: 2 }} />}

            <ComposerToolbar
              config={config}
              touch={shared}
              hasContent={hasContent}
              isEditing={!!isEditing}
              onAttach={() => {
                Keyboard.dismiss();
                setSheetVisible(true);
              }}
              onOpenSheet={openConfigSheet}
              onSend={() => void handleSend()}
              onSteer={canSteer ? () => void handleSend(true) : undefined}
              sendDisabled={sendDisabled}
              contextPercent={contextPercent}
              isWorking={isWorking}
              isStopping={isStopping}
              onStop={onStop}
              isSending={sending || saving}
              voice={voice}
            />
          </View>
        </View>
      </KeyboardDock>

      <ComposerSheets config={config} active={activeSheet} onClose={() => setActiveSheet(null)} />

      <AttachmentSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        onPickPhoto={pickFromLibrary}
        onOpenCamera={openCamera}
        onPickFiles={pickFiles}
      />

      <ImageLightbox
        images={images.map((img) => ({ mediaType: img.mediaType, data: img.base64 }))}
        initialIndex={previewIndex ?? 0}
        visible={previewIndex !== null}
        onClose={() => setPreviewIndex(null)}
      />
    </>
  );
});
