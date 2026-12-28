import { useReplyPlaceholder } from '../conversations/OpenedConversation';
import { useComposerImages } from './composer/useComposerImages';
import { useComposerSend } from './composer/useComposerSend';
import { memo, useState, useRef, useCallback, type ReactNode } from 'react';
import { View, Keyboard } from 'react-native';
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
import { AttachButton } from './composer/AttachButton';
import { QuotePill } from './composer/QuotePill';
import { ComposerToolbar } from './composer/ComposerToolbar';
import { ComposerSheets, type ComposerSheetView } from './composer/ComposerSheets';
import { useKeyboardUp } from '../../hooks/useKeyboardUp';
import { useComposerDraft } from './composer/useComposerDraft';
import { useComposerConfig } from './composer/useComposerConfig';
import { PasteInputWrapper } from './composer/PasteInputWrapper';
import { useContextPicker } from '../../hooks/useContextPicker';
import type { PickerItem } from '../../hooks/useContextPicker';
import { useDraftSending } from '../../store/composer-drafts';
import { useComposerQuoteStore } from '../../store/composer-quote';

export interface SelectedImage {
  uri: string;
  base64: string;
  mediaType: string;
  name: string;
}

const cardShadowOpacity = { light: 0.05, dark: 0.25 };

interface ComposerProps {
  onFocusChange?: (focused: boolean) => void;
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
  voice?: { panel: ReactNode; button: ReactNode };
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
  onFocusChange,
}: ComposerProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const shadow = MV_SHADOWS[t.name];

  const [focused, setFocused] = useState(false);
  const replyPlaceholder = useReplyPlaceholder();
  const [sheetVisible, setSheetVisible] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [activeSheet, setActiveSheet] = useState<ComposerSheetView | null>(null);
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
  const { handlePaste, pickFromLibrary, openCamera, removeImage } = useComposerImages(images, setImages);

  const quote = useComposerQuoteStore((s) => s.quote);
  const clearQuote = useComposerQuoteStore((s) => s.clearQuote);

  const hasContent = text.trim().length > 0 || images.length > 0 || quote !== null;

  const compact = !focused && !isEditing && !hasContent && text.length === 0;
  const attach = () => {
    Keyboard.dismiss();
    setSheetVisible(true);
  };

  const picker = useContextPicker({ text, chatId, projectId, projectPath, adapterId });

  const handleSelectItem = useCallback((item: PickerItem) => setText(picker.selectItem(item)), [picker, setText]);

  const { send, saving } = useComposerSend({
    chatId,
    draftKey,
    edit,
    isEditing: Boolean(isEditing),
    onEndEdit,
    expand: picker.expandSessionReferences,
    markReferences: picker.markReferences,
    onSend,
  });
  const handleSend = (steer?: boolean) => {
    if (hasContent && !sendDisabled) void send(steer);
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
              borderColor: shared && focused ? hexAlpha(t.text, 0.28) : t.borderH,
              shadowColor: shadow.shadowColor,
              shadowOffset: { width: 0, height: shared ? 3 : 8 },
              shadowOpacity: shared ? cardShadowOpacity[t.name] : shadow.shadowOpacity * 0.5,
              shadowRadius: shared ? 5 : 22,
            }}
          >
            {voice?.panel}

            {quote ? <QuotePill quote={quote} onDismiss={clearQuote} /> : null}

            {images.length > 0 ? (
              <AttachmentThumbs images={images} onPreview={setPreviewIndex} onRemove={removeImage} />
            ) : null}

            <View style={compact ? { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 } : undefined}>
              {compact && <AttachButton touch onAttach={attach} />}
              <View
                style={
                  compact
                    ? { flex: 1, minWidth: 0 }
                    : { paddingHorizontal: 16, paddingTop: shared ? 8 : 11, paddingBottom: shared ? 0 : 7 }
                }
              >
                <PasteInputWrapper onPaste={isEditing ? undefined : handlePaste}>
                  <TextInput
                    ref={inputRef}
                    testID="composer-input"
                    accessibilityLabel="Message"
                    keyboardAppearance={t.name}
                    style={{
                      fontSize: shared ? 17 : 16,
                      lineHeight: 22,
                      minHeight: compact ? 44 : 22,
                      maxHeight: compact ? 44 : shared ? 132 : 110,
                      paddingTop: compact ? 11 : shared ? 0 : 3,
                      paddingBottom: compact ? 11 : shared ? 0 : 5,
                      color: t.text,
                      textAlignVertical: 'top',
                    }}
                    placeholder={quote ? 'Add a message…' : replyPlaceholder}
                    placeholderTextColor={t.text4}
                    value={text}
                    onChangeText={setText}
                    onFocus={() => {
                      setFocused(true);
                      onFocusChange?.(true);
                    }}
                    onBlur={() => {
                      setFocused(false);
                      onFocusChange?.(false);
                    }}
                    editable
                    multiline
                  />
                </PasteInputWrapper>
              </View>

              {!compact && !shared && !isEditing && (
                <View className="h-hairline bg-mv-hairline" style={{ marginHorizontal: 2 }} />
              )}

              <ComposerToolbar
                config={config}
                touch={shared}
                hasContent={hasContent}
                isEditing={!!isEditing}
                compact={compact}
                onCancel={onEndEdit}
                onAttach={attach}
                onOpenSheet={openConfigSheet}
                onSend={() => handleSend()}
                onSteer={canSteer ? () => handleSend(true) : undefined}
                sendDisabled={sendDisabled}
                contextPercent={contextPercent}
                isWorking={isWorking}
                isStopping={isStopping}
                onStop={onStop}
                isSending={sending || saving}
                voiceButton={voice?.button}
              />
            </View>
          </View>
        </View>
      </KeyboardDock>

      <ComposerSheets config={config} active={activeSheet} onClose={() => setActiveSheet(null)} />

      {!isEditing && (
        <AttachmentSheet
          visible={sheetVisible}
          onClose={() => setSheetVisible(false)}
          onPickPhoto={pickFromLibrary}
          onOpenCamera={openCamera}
        />
      )}

      <ImageLightbox
        images={images.map((img) => ({ mediaType: img.mediaType, data: img.base64 }))}
        initialIndex={previewIndex ?? 0}
        visible={previewIndex !== null}
        onClose={() => setPreviewIndex(null)}
      />
    </>
  );
});
