import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useChatsStore } from '../../store/chats';
import { Text } from '../../components/ui/text';
import { MV_CHAT } from '../../gallery/fixtures';
import { measure } from '../../gallery/transcript-bench/measure';
import { transcriptBenchEnabled } from '../../gallery/transcript-bench/probe';
import { chatId } from '../../gallery/transcript-bench/replay';

const chat = { ...MV_CHAT, id: chatId, title: 'Transcript benchmark' };

export default function TranscriptBench() {
  const [rate, setRate] = useState(0);
  const [report, setReport] = useState('Preparing synthetic replay');
  const stop = useRef<() => void>(undefined);

  function run() {
    if (stop.current) return;
    const started = performance.now();
    const runId = randomUUID();
    const rates = [30, 60, 30, 60, 30, 60, 30, 60];
    const warmRuns: Record<string, number>[] = [];
    let coldFirstRowMs = 0;
    const file = new File(Paths.document, 'transcript-baseline.json');
    if (file.exists) file.delete();

    function finish(result: object) {
      stop.current?.();
      stop.current = undefined;
      setRate(0);
      const output = JSON.stringify({ runId, ...result }, null, 2);
      file.create();
      file.write(output);
      setReport(output);
    }

    function start(index: number, openedAt = performance.now()) {
      const next = rates[index];
      useChatsStore.getState().addChat(chat);
      setRate(next);
      stop.current = measure(
        next,
        openedAt,
        (result) => {
          stop.current = undefined;
          if (index === 0) coldFirstRowMs = result.firstRowMs;
          if (index >= 2) warmRuns.push(result);
          closeChat();
          if (index + 1 < rates.length) {
            const timer = setTimeout(() => start(index + 1), 500);
            stop.current = () => clearTimeout(timer);
            return;
          }
          finish({ coldFirstRowMs, warmRuns });
        },
        (error) => {
          closeChat();
          finish({ error: String(error) });
        },
      );
      router.push(`/chat/${chatId}`);
    }

    function closeChat() {
      router.back();
      useChatsStore.getState().removeChat(chatId);
    }
    start(0, started);
  }

  useEffect(() => {
    if (!transcriptBenchEnabled) return;
    const auto = setTimeout(run, 1000);
    return () => {
      clearTimeout(auto);
      stop.current?.();
    };
  }, []);

  if (!transcriptBenchEnabled) return null;
  return (
    <SafeAreaView className="flex-1 bg-mv-window-bg" edges={['top']}>
      <ScrollView contentContainerClassName="gap-3 px-4 pb-8 pt-3">
        <Pressable onPress={run} disabled={rate !== 0} accessibilityRole="button">
          <Text className="text-mv-text">Run 30 and 60 updates/s</Text>
        </Pressable>
        <Text selectable className="text-mv-text">
          {report}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
