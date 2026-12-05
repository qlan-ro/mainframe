import { View } from 'react-native';
import { Text } from '../../ui/text';
import { HelpCircle, Check } from 'lucide-react-native';
import type { AskUserQuestionAnswer, ToolCallResult } from '@qlan-ro/mainframe-types';
import { CollapsibleToolCard } from './CollapsibleToolCard';
import { StatusDot, useToolTheme, type ToolCallProps } from './shared';

interface Question {
  question: string;
  header?: string;
  options: { label: string; description?: string }[];
  multiSelect?: boolean;
}

type Answer = AskUserQuestionAnswer & { choices?: string[]; other?: string; otherIndex?: number };

function orderedAnswers(entry: Answer) {
  const answers = (entry.choices ?? entry.answer).map((label) => ({ label, isOther: false }));
  if (entry.other) {
    answers.splice(entry.otherIndex ?? answers.length, 0, { label: entry.other, isOther: true });
  }
  return answers;
}

function toToolCallResult(result: unknown): ToolCallResult | undefined {
  if (typeof result === 'object' && result !== null && 'content' in result) {
    return result as ToolCallResult;
  }
  return undefined;
}

export function AskUserQuestionToolCard({ args, result, isError }: ToolCallProps) {
  const t = useToolTheme();
  const questions = (args.questions as Question[] | undefined) ?? [];
  const tcResult = toToolCallResult(result);
  const answered = tcResult !== undefined;
  const askUserQuestion: Answer[] = tcResult?.askUserQuestion ?? [];

  const firstHeader = questions[0]?.header ?? questions[0]?.question ?? '';
  const firstAnswer = askUserQuestion[0];
  const shortAnswerText =
    answered && questions.length === 1 && firstAnswer
      ? orderedAnswers(firstAnswer)
          .map(({ label }) => label)
          .filter(Boolean)
          .join(', ')
      : undefined;

  const headerLabel = shortAnswerText ? `${firstHeader} — ${shortAnswerText}` : firstHeader;

  return (
    <CollapsibleToolCard
      variant="compact"
      disabled={!answered}
      hideToggle
      header={
        <>
          <HelpCircle size={14} color={t.accent} />
          <Text className="flex-1 text-mv-13 text-mv-text-2" numberOfLines={1}>
            {headerLabel}
          </Text>
        </>
      }
      trailing={<StatusDot result={result} isError={isError} />}
    >
      <View className="gap-3">
        {askUserQuestion.length > 0
          ? askUserQuestion.map((entry, i) => {
              const question = questions.find((q) => q.question === entry.question) ?? questions[i];
              return (
                <View key={i} className="gap-1">
                  <Text className="text-mv-13 text-mv-text">{entry.question}</Text>
                  <AnswerDisplay options={question?.options ?? []} answers={orderedAnswers(entry)} />
                  {entry.notes ? <Text className="text-mv-12 text-mv-text-3">{entry.notes}</Text> : null}
                  {entry.preview ? <Text className="text-mv-12 text-mv-text-3">{entry.preview}</Text> : null}
                </View>
              );
            })
          : questions.map((q, i) => (
              <View key={i} className="gap-1">
                <Text className="text-mv-13 text-mv-text">{q.question}</Text>
              </View>
            ))}
      </View>
    </CollapsibleToolCard>
  );
}

function AnswerDisplay({
  options,
  answers,
}: {
  options: { label: string }[];
  answers: ReturnType<typeof orderedAnswers>;
}) {
  const t = useToolTheme();
  if (!answers.length) return null;

  return (
    <View className="flex-row flex-wrap gap-1.5">
      {answers.map(({ label, isOther }) => {
        const knownOption = !isOther && options.some((o) => o.label === label);
        return (
          <View
            key={isOther ? 'other' : `option-${label}`}
            className={`flex-row items-center gap-1 rounded-full px-2 py-0.5 ${
              knownOption ? 'bg-mv-accent/10 border-hairline border-mv-accent/30' : 'bg-mv-chip-bg'
            }`}
          >
            <Check size={11} color={knownOption ? t.accent : t.text3} />
            <Text className={`text-mv-12 ${knownOption ? 'text-mv-accent' : 'text-mv-text-3'}`}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}
