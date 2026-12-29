import { Pressable, View } from 'react-native';
import { X } from 'lucide-react-native';
import { Spin } from '../ui/spin';
import { Text } from '../ui/text';
import { BackButton, HeaderFrame, ParentLine, useHeaderTheme } from './HeaderFrame';
import type { TranscriptPage } from './embed/useTranscriptPages';

interface Props {
  page: TranscriptPage;
  chatTitle: string;
  onBack: () => void;
  /** Straight to the chat, from a page another page opened. */
  onClose: () => void;
}

function CloseButton({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  return (
    <Pressable
      testID="chat-page-close"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="h-11 w-11 items-center justify-center"
    >
      <X size={22} strokeWidth={2.25} color={color} />
    </Pressable>
  );
}

/** Takes the place of the chat's header while a file, a picture or an agent covers the transcript. */
export function PageBar({ page, chatTitle, onBack, onClose }: Props) {
  const t = useHeaderTheme();
  const picture = page.kind === 'picture';
  const title = (
    <Text
      accessibilityRole="header"
      numberOfLines={1}
      style={{ color: t.text, fontSize: 17, fontWeight: '600', flexShrink: 1 }}
    >
      {page.title}
    </Text>
  );
  if (picture)
    return (
      <HeaderFrame right={<CloseButton label="Close picture" color={t.text2} onPress={onBack} />}>
        <View className="min-w-0 flex-1 pl-2">{title}</View>
      </HeaderFrame>
    );
  return (
    <HeaderFrame
      left={<BackButton onPress={onBack} />}
      right={page.from && <CloseButton label="Back to the chat" color={t.accentInk} onPress={onClose} />}
    >
      <View testID="chat-header-title" className="min-w-0 flex-1 items-center px-1">
        <View className="flex-row items-center" style={{ gap: 6 }}>
          {page.working && (
            <View accessible accessibilityLabel="Working">
              <Spin size={14} color={t.live} />
            </View>
          )}
          {title}
        </View>
        {page.kind === 'agent' && <ParentLine title={page.from ?? chatTitle} />}
      </View>
    </HeaderFrame>
  );
}
