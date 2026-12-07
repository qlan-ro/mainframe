import { useState, useCallback } from 'react';
import { View, Pressable, ScrollView } from 'react-native';
import { Text, TextInput } from '../ui/text';
import { useColorScheme } from 'nativewind';
import { HelpCircle } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import type { ControlRequest } from '@qlan-ro/mainframe-types';
import { MV_LIGHT, MV_DARK } from '../../theme/tokens';
import { Btn } from '../ui/btn';
import { CardShell } from './PermissionCard';

interface Question {
  question: string;
  header?: string;
  options: { label: string; description?: string }[];
  multiSelect?: boolean;
}

export type QuestionAnswers = Record<string, { options: string[]; other?: string; otherIndex?: number }>;

interface AskUserQuestionCardProps {
  request: ControlRequest;
  onRespond: (
    behavior: 'allow' | 'deny',
    alwaysAllow?: undefined,
    overrideInput?: Record<string, unknown>,
    message?: string,
    executionMode?: string,
    clearContext?: boolean,
    questionAnswers?: QuestionAnswers,
  ) => void;
}

const OTHER_KEY = '__other__';

export function AskUserQuestionCard({ request, onRespond }: AskUserQuestionCardProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const questions: Question[] = (request.input.questions as Question[]) || [];
  const [selections, setSelections] = useState<Map<number, Set<string>>>(() => new Map());
  const [otherTexts, setOtherTexts] = useState<Map<number, string>>(() => new Map());
  const [currentIndex, setCurrentIndex] = useState(0);

  const activeQuestion = questions[currentIndex];
  const activeSelection = selections.get(currentIndex) || new Set<string>();
  const hasSelection = activeSelection.size > 0;
  const isLast = currentIndex === questions.length - 1;
  const title = activeQuestion?.header || 'Question';
  const rows: { label: string; description?: string; value?: string }[] = activeQuestion
    ? [...activeQuestion.options, { label: 'Other…', value: OTHER_KEY }]
    : [];

  const toggleOption = useCallback(
    (label: string) => {
      const multi = activeQuestion?.multiSelect ?? false;
      setSelections((prev) => {
        const next = new Map(prev);
        const current = new Set(prev.get(currentIndex) || []);
        if (current.has(label)) {
          current.delete(label);
        } else {
          if (!multi) current.clear();
          current.add(label);
        }
        next.set(currentIndex, current);
        return next;
      });
    },
    [currentIndex, activeQuestion?.multiSelect],
  );

  const handleSubmit = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const entries = questions.map((q, i) => {
      const selected = selections.get(i);
      const picks = [...(selected ?? [])].filter(Boolean);
      const options = picks.filter((label) => label !== OTHER_KEY);
      const otherIndex = picks.indexOf(OTHER_KEY);
      const other = selected?.has(OTHER_KEY) ? otherTexts.get(i) : undefined;
      const labels = picks.map((label) => (label === OTHER_KEY ? (other ?? '') : label)).filter(Boolean);
      return {
        question: q.question,
        answer: q.multiSelect ? labels : (labels[0] ?? ''),
        selection: other ? { options, other, ...(otherIndex < options.length && { otherIndex }) } : { options },
      };
    });
    const answers = Object.fromEntries(entries.map(({ question, answer }) => [question, answer]));
    const questionAnswers = Object.fromEntries(entries.map(({ question, selection }) => [question, selection]));
    onRespond('allow', undefined, { ...request.input, answers }, undefined, undefined, undefined, questionAnswers);
  }, [questions, selections, otherTexts, onRespond, request.input]);

  const handleSkip = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onRespond('deny');
  }, [onRespond]);

  if (!activeQuestion) return null;

  return (
    <CardShell
      testID="ask-user-question-card"
      icon={<HelpCircle color={t.accent} size={15} />}
      iconClassName="bg-mv-accent/10"
      title={title}
      right={
        questions.length > 1 ? (
          <Text className="text-mv-13 text-mv-text-3">
            {currentIndex + 1} of {questions.length}
          </Text>
        ) : undefined
      }
    >
      <View className="px-4 pb-4 pt-2.5">
        <Text className="mb-2.5 text-mv-14 text-mv-text-2">{activeQuestion.question}</Text>

        <ScrollView style={{ maxHeight: 280 }}>
          <View className="mb-3">
            {rows.map((opt, i) => {
              const key = opt.value ?? opt.label;
              const selected = activeSelection.has(key);
              const isOther = key === OTHER_KEY;
              return (
                <Pressable
                  key={key}
                  testID={`ask-user-question-card-option-${i}`}
                  onPress={() => toggleOption(key)}
                  className="mb-[7px] flex-row items-center gap-3 rounded-[9px] px-3 py-2.5"
                  style={{
                    backgroundColor: selected ? t.selBg : t.content2,
                    borderWidth: selected ? 1 : 0.5,
                    borderColor: selected ? t.accent : t.hairline,
                  }}
                >
                  <View
                    className={`h-[18px] w-[18px] items-center justify-center ${activeQuestion.multiSelect && !isOther ? 'rounded-[5px]' : 'rounded-full'}`}
                    style={{
                      borderWidth: selected ? 0 : 1.5,
                      borderColor: t.text4,
                      backgroundColor: selected ? t.accent : 'transparent',
                    }}
                  >
                    {selected ? <View className="h-1.5 w-1.5 rounded-full bg-mv-on-accent" /> : null}
                  </View>
                  <View className="flex-1">
                    <Text className={`text-mv-15 text-mv-text ${selected ? 'font-semibold' : ''}`}>{opt.label}</Text>
                    {opt.description ? (
                      <Text className="mt-0.5 text-mv-12 text-mv-text-3">{opt.description}</Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          {activeSelection.has(OTHER_KEY) && (
            <TextInput
              testID="ask-user-question-card-other-input"
              autoFocus
              placeholder="Type your answer..."
              placeholderTextColor={t.text3}
              value={otherTexts.get(currentIndex) || ''}
              onChangeText={(text) =>
                setOtherTexts((prev) => {
                  const next = new Map(prev);
                  next.set(currentIndex, text);
                  return next;
                })
              }
              className="mb-2 rounded-lg border-hairline border-mv-border bg-mv-content-2 px-3 py-2 text-mv-15 text-mv-text"
            />
          )}
        </ScrollView>

        <View className="mt-1 flex-row items-center justify-between">
          <View>
            {currentIndex > 0 && (
              <Pressable testID="ask-user-question-card-back" onPress={() => setCurrentIndex((i) => i - 1)}>
                <Text className="text-mv-15 text-mv-text-3">Back</Text>
              </Pressable>
            )}
          </View>
          <View className="flex-row gap-2">
            <Btn testID="ask-user-question-card-skip" kind="secondary" small onPress={handleSkip}>
              Skip
            </Btn>
            {isLast ? (
              <Btn
                testID="ask-user-question-card-submit"
                kind="primary"
                small
                disabled={!hasSelection}
                onPress={handleSubmit}
              >
                Submit
              </Btn>
            ) : (
              <Btn
                testID="ask-user-question-card-next"
                kind="primary"
                small
                disabled={!hasSelection}
                onPress={() => setCurrentIndex((i) => i + 1)}
              >
                Next
              </Btn>
            )}
          </View>
        </View>
      </View>
    </CardShell>
  );
}
