import { useComposerImages } from './composer/useComposerImages';
import { transcriptBenchEnabled, transcriptProbe } from '../../gallery/transcript-bench/probe';
import { ApiRequestError } from '../../lib/api';
import { memo, useState, useRef, useCallback, useEffect } from 'react';
import { Alert, View, KeyboardAvoidingView, Keyboard, Platform } from 'react-native';
import { TextInput, type TextInputHandle } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from 'nativewind';
import { MV_DARK, MV_LIGHT, MV_SHADOWS, hexAlpha } from '../../theme/tokens';
import { AttachmentSheet } from './AttachmentSheet';
import { ImageLightbox } from './ImageLightbox';
import { ContextPickerList } from './ContextPickerList';
import type { QueuedDraft } from './composer/queued-draft';
import { AttachmentThumbs } from './composer/AttachmentThumbs';
import { EditingBanner } from './composer/EditingBanner';
import { QuotePill } from './composer/QuotePill';
import { ComposerToolbar } from './composer/ComposerToolbar';
import { ComposerSheets, type ComposerSheetView } from './composer/ComposerSheets';
import { useComposerConfig } from './composer/useComposerConfig';
import { PasteInputWrapper } from './composer/PasteInputWrapper';
import { useContextPicker } from '../../hooks/useContextPicker';
import type { PickerItem } from '../../hooks/useContextPicker';
import { useComposerQuoteStore } from '../../store/composer-quote';
import { formatQuotedMessage } from '../../lib/message-text';
import { parseCommandMetadata } from '../../lib/composer-command';

export interface SelectedImage {
  uri: string;
  base64: string;
  mediaType: string;
  name: string;
}

const cardShadowOpacity = { light: 0.05, dark: 0.25 };

interface ComposerProps {
  onSend: (
    text: string,
    images: SelectedImage[],
    metadata?: { command?: { name: string; source: string; args?: string } },
    steer?: boolean,
  ) => void | Promise<void>;
  shared?: boolean;
  canSteer?: boolean;
  contextPercent?: number;
  queuedCount?: number;
  sendDisabled?: boolean;
  chatId: string;
  projectId?: string;
  projectPath?: string;
  adapterId?: string;
  copiedDraft?: QueuedDraft | null;
  onCopiedDraftConsumed?: () => void;
  prefillText?: string | null;
  onPrefillConsumed?: () => void;
  isEditing?: boolean;
  onCancelEdit?: () => void;
  /** A turn is running: an empty composer's send slot becomes Stop. */
  isWorking?: boolean;
  /** Stop was tapped and the run has not settled yet. */
  isStopping?: boolean;
  onStop?: () => void;
}

export const Composer = memo(function Composer({
  onSend,
  shared,
  canSteer,
  contextPercent,
  queuedCount,
  sendDisabled,
  chatId,
  projectId,
  projectPath,
  adapterId,
  copiedDraft,
  onCopiedDraftConsumed,
  prefillText,
  onPrefillConsumed,
  isEditing,
  onCancelEdit,
  isWorking,
  isStopping,
  onStop,
}: ComposerProps) {
  if (transcriptBenchEnabled) transcriptProbe.current?.composer();
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const shadow = MV_SHADOWS[t.name];

  const [focused, setFocused] = useState(false);
  const [text, setText] = useState('');
  const { images, setImages, handlePaste, pickFromLibrary, openCamera, removeImage } = useComposerImages();
  const [sheetVisible, setSheetVisible] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [activeSheet, setActiveSheet] = useState<ComposerSheetView | null>(null);
  const sendingRef = useRef(false);
  const inputRef = useRef<TextInputHandle>(null);
  const insets = useSafeAreaInsets();
  const [keyboardUp, setKeyboardUp] = useState(false);

  // KeyboardAvoidingView pads by the full keyboard height, which already covers the
  // home indicator — keeping the safe-area inset too would float the bar above the keys.
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const config = useComposerConfig(
    chatId,
    shared ? { queuedCount: queuedCount ?? 0, running: Boolean(isWorking) } : undefined,
  );

  useEffect(() => {
    if (prefillText != null) {
      setText(prefillText);
      onPrefillConsumed?.();
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [prefillText, onPrefillConsumed]);

  useEffect(() => {
    if (!copiedDraft) return;
    setText((current) => [current, copiedDraft.text].filter(Boolean).join('\n\n'));
    setImages((current) => [...current, ...copiedDraft.images]);
    onCopiedDraftConsumed?.();
    inputRef.current?.focus();
  }, [copiedDraft, onCopiedDraftConsumed, setImages]);

  const quote = useComposerQuoteStore((s) => s.quote);
  const clearQuote = useComposerQuoteStore((s) => s.clearQuote);

  // A pending quote belongs to the transcript it was picked from.
  useEffect(() => () => clearQuote(), [chatId, clearQuote]);

  const hasContent = text.trim().length > 0 || images.length > 0 || quote !== null;

  const picker = useContextPicker({ text, chatId, projectId, projectPath, adapterId });

  const handleSelectItem = useCallback((item: PickerItem) => setText(picker.selectItem(item)), [picker]);

  const pickFiles = useCallback(() => {
    // No document-picker dependency wired up yet — placeholder to match the attach sheet's 3-tile layout.
    console.warn('[Composer] file attachment is not implemented yet');
  }, []);

  const handleSend = async (steer?: boolean) => {
    if (!hasContent || sendDisabled || sendingRef.current) return;
    sendingRef.current = true;
    const trimmed = text.trim();
    const metadata = parseCommandMetadata(trimmed, picker.resolveCommand);

    try {
      const content = picker.expandSessionReferences(formatQuotedMessage(quote, trimmed));
      if (steer) await onSend(content, images, metadata, true);
      else await onSend(content, images, metadata);
      setText((current) => (current === text ? '' : current));
      if (!isEditing) setImages((current) => current.filter((image) => !images.includes(image)));
      if (useComposerQuoteStore.getState().quote === quote) clearQuote();
    } catch (error) {
      if (
        isEditing &&
        error instanceof ApiRequestError &&
        error.status === 409 &&
        error.code === 'queued_message_gone'
      ) {
        onCancelEdit?.();
        Alert.alert('This message was already sent. Your edit is still in the composer.');
        return;
      }
      Alert.alert(
        isEditing ? 'Queued edit failed' : 'Send failed',
        error instanceof Error ? error.message : 'Try again.',
      );
    } finally {
      sendingRef.current = false;
    }
  };

  const openConfigSheet = useCallback((view: ComposerSheetView) => {
    Keyboard.dismiss();
    setActiveSheet(view);
  }, []);

  return (
    <>
      {picker.isOpen && <ContextPickerList items={picker.items} onSelect={handleSelectItem} />}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={0}>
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
            {isEditing ? (
              <EditingBanner
                onCancel={() => {
                  onCancelEdit?.();
                  setText('');
                }}
              />
            ) : null}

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
                  placeholder={quote ? 'Add a message…' : 'Reply to Mainframe…'}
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
            />
          </View>
        </View>
      </KeyboardAvoidingView>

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
