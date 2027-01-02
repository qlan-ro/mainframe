import type {
  ControlRequest,
  ControlResponse,
  CreateElicitationResponse,
  ElicitationContentValue,
  FormQuestionField,
} from '@qlan-ro/mainframe-types';
import { readQuestions } from '@qlan-ro/mainframe-client-core/transcript/tools/markers/question-record';
import { answerKey, type AskQuestion } from './answers';

/** A question form as the daemon sent it: the card's request, each question's fields, and their schemas. */
export interface AcpQuestionForm {
  control: ControlRequest;
  fields: FormQuestionField[];
  properties: Record<string, unknown>;
}

type FormQuestion = Omit<AskQuestion, 'options'> & {
  options?: { label: string; value?: string | number | boolean }[];
};

/** Typed text for a number field goes out as a number; anything else as the text. */
function typedValue(text: string, property: unknown): string | number {
  const type = (property as { type?: unknown } | undefined)?.type;
  const number = Number(text);
  return (type === 'number' || type === 'integer') && Number.isFinite(number) ? number : text;
}

/**
 * The question card's answer as `elicitation/create` content: each picked
 * choice as the value its field offers, typed text in the question's own
 * free-text field, or as the answer itself where it has none. Skipping the
 * whole request declines it.
 */
export function buildAcpFormAnswer(form: AcpQuestionForm, response: ControlResponse): CreateElicitationResponse {
  if (response.behavior !== 'allow') return { action: 'decline' };
  const questions = readQuestions(form.control.input.questions) as FormQuestion[];
  const content: Record<string, ElicitationContentValue> = {};
  form.fields.forEach(({ field, other }, index) => {
    const question = questions[index];
    const selection = question && response.questionAnswers?.[answerKey(question)];
    if (!selection) return;
    const values = selection.options.flatMap((label) => {
      const choice = question.options?.find((option) => option.label === label);
      return choice ? [choice.value ?? label] : [];
    });
    const [first] = values;
    if (first !== undefined) content[field] = question.multiSelect ? values.map(String) : first;
    const text = selection.other?.trim();
    if (!text) return;
    if (other) content[other] = text;
    else if (first === undefined) content[field] = typedValue(text, form.properties[field]);
  });
  return { action: 'accept', content };
}
