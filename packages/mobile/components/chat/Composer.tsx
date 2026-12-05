import { transcriptBenchEnabled, transcriptProbe } from '../../gallery/transcript-bench/probe';
import { ApiRequestError } from '../../lib/api';
import { memo, useState, useRef, useCallback, useEffect } from 'react';
import { Alert, View, KeyboardAvoidingView, Keyboard, Platform } from 'react-native';
import { TextInput, type TextInputHandle } from '../ui/text';
import type { PasteEventPayload } from 'expo-paste-input';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from 'nativewind';
import * as ImagePicker from 'expo-image-picker';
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
import { imagesFromPaste } from './composer/pasted-images';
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

interface ComposerProps {
  onSend: (
    text: string,
    images: SelectedImage[],
    metadata?: { command?: { name: string; source: string; args?: string } },
  ) => void | Promise<void>;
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

const MAX_IMAGES = 5;

export const Composer = memo(function Composer({
  onSend,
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

  const [text, setText] = useState('');
  const [images, setImages] = useState<SelectedImage[]>([]);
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

  const config = useComposerConfig(chatId);

  useEffect(() => {
    if (prefillText) {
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
  }, [copiedDraft, onCopiedDraftConsumed]);

  const quote = useComposerQuoteStore((s) => s.quote);
  const clearQuote = useComposerQuoteStore((s) => s.clearQuote);

  // A pending quote belongs to the transcript it was picked from.
  useEffect(() => () => clearQuote(), [chatId, clearQuote]);

  const hasContent = text.trim().length > 0 || images.length > 0 || quote !== null;

  const handlePaste = useCallback(async (payload: PasteEventPayload) => {
    const pasted = await imagesFromPaste(payload);
    if (pasted.length > 0) setImages((prev) => [...prev, ...pasted.slice(0, Math.max(0, MAX_IMAGES - prev.length))]);
  }, []);

  const picker = useContextPicker({ text, chatId, projectId, projectPath, adapterId });

  const handleSelectItem = useCallback((item: PickerItem) => setText(picker.selectItem(item)), [picker]);

  const pickFromLibrary = useCallback(async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      base64: true,
      quality: 0.8,
      selectionLimit: MAX_IMAGES,
    });
    if (result.canceled) return;
    const picked: SelectedImage[] = result.assets
      .filter((a) => a.base64)
      .map((a) => ({
        uri: a.uri,
        base64: a.base64!,
        mediaType: a.mimeType ?? 'image/jpeg',
        name: a.fileName ?? `image-${Date.now()}.jpg`,
      }));
    setImages((prev) => [...prev, ...picked.slice(0, Math.max(0, MAX_IMAGES - prev.length))]);
  }, []);

  const openCamera = useCallback(async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePicker.launchCameraAsync({ base64: true, quality: 0.8 });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset?.base64) return;
    setImages((prev) =>
      prev.length >= MAX_IMAGES
        ? prev
        : [
            ...prev,
            {
              uri: asset.uri,
              base64: asset.base64!,
              mediaType: asset.mimeType ?? 'image/jpeg',
              name: asset.fileName ?? `photo-${Date.now()}.jpg`,
            },
          ],
    );
  }, []);

  const removeImage = useCallback((idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  const pickFiles = useCallback(() => {
    // No document-picker dependency wired up yet — placeholder to match the attach sheet's 3-tile layout.
    console.warn('[Composer] file attachment is not implemented yet');
  }, []);

  const handleSend = async () => {
    if (!hasContent || sendingRef.current) return;
    sendingRef.current = true;
    const trimmed = text.trim();
    const metadata = parseCommandMetadata(trimmed, picker.resolveCommand);

    try {
      await onSend(picker.expandSessionReferences(formatQuotedMessage(quote, trimmed)), images, metadata);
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
          style={{ paddingHorizontal: 12, paddingTop: 6, paddingBottom: keyboardUp ? 10 : Math.max(insets.bottom, 10) }}
        >
          <View
            style={{
              borderRadius: 18,
              backgroundColor: t.content,
              borderWidth: 0.5,
              borderColor: isEditing ? hexAlpha(t.amber, 0.67) : t.borderH,
              shadowColor: shadow.shadowColor,
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: shadow.shadowOpacity * 0.5,
              shadowRadius: 22,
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

            <View style={{ paddingHorizontal: 16, paddingTop: 11, paddingBottom: 7 }}>
              <PasteInputWrapper onPaste={handlePaste}>
                <TextInput
                  ref={inputRef}
                  testID="composer-input"
                  style={{
                    fontSize: 16,
                    lineHeight: 22,
                    minHeight: 22,
                    maxHeight: 110,
                    paddingTop: 3,
                    paddingBottom: 5,
                    color: t.text,
                    textAlignVertical: 'top',
                  }}
                  placeholder={quote ? 'Add a message…' : 'Reply to Mainframe…'}
                  placeholderTextColor={t.text4}
                  value={text}
                  onChangeText={setText}
                  editable
                  multiline
                />
              </PasteInputWrapper>
            </View>

            <View className="h-hairline bg-mv-hairline" style={{ marginHorizontal: 2 }} />

            <ComposerToolbar
              config={config}
              hasContent={hasContent}
              isEditing={!!isEditing}
              onAttach={() => {
                Keyboard.dismiss();
                setSheetVisible(true);
              }}
              onOpenSheet={openConfigSheet}
              onSend={handleSend}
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
