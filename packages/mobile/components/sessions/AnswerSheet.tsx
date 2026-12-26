import { useIsFocused } from 'expo-router';
import { useEffect, useId } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { PortalHost } from 'react-native-teleport';
import type { SessionRowVM } from '../SessionRow';
import { Text } from '../ui/text';
import { useTranscriptHost } from '../chat/embed/TranscriptHost';
import { TranscriptFailure } from '../chat/embed/TranscriptFailure';

interface Props {
  id: string;
  rows: SessionRowVM[];
  select: (id: string | null) => void;
  open: (id: string) => void;
}

export function AnswerSheet({ id, rows, select, open }: Props) {
  const name = useId();
  const { activate, failure, retry } = useTranscriptHost();
  const focused = useIsFocused();
  const waiting = rows.filter((item) => item.answerable);
  const row = waiting.find((item) => item.id === id);
  const visible = focused && !!row;
  useEffect(() => (visible ? activate(id, name) : undefined), [activate, visible, id, name]);
  useEffect(() => {
    if (!focused) select(null);
    else if (!row) select(waiting[0]?.id ?? null);
  }, [focused, row, waiting, select]);
  if (!focused || !row) return null;
  return (
    <Modal animationType="slide" transparent onRequestClose={() => select(null)}>
      <View className="flex-1 justify-end bg-mv-scrim">
        <Pressable accessible={false} className="flex-1" onPress={() => select(null)} />
        <View className="overflow-hidden rounded-t-r13 bg-mv-content" style={{ height: '72%' }}>
          <View className="flex-row items-center gap-2 px-4">
            <View className="flex-1 py-3">
              <Text className="text-mv-13 text-mv-text-2">
                {waiting.indexOf(row) + 1} of {waiting.length} waiting
              </Text>
              <Text className="text-mv-16 font-semibold text-mv-text" numberOfLines={1}>
                {row.title}
              </Text>
            </View>
            <Pressable accessibilityRole="button" className="min-h-11 justify-center" onPress={() => select(null)}>
              <Text className="text-mv-accent">Close</Text>
            </Pressable>
          </View>
          <View className="flex-1">
            <PortalHost name={name} style={{ flex: 1 }} />
            {failure && <TranscriptFailure failure={failure} retry={retry} />}
          </View>
          <Pressable
            accessibilityRole="button"
            className="min-h-11 items-center justify-center mb-6"
            onPress={() => {
              select(null);
              open(id);
            }}
          >
            <Text className="text-mv-accent">Open session</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
