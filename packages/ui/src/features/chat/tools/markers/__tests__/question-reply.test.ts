import { expect, it } from 'vitest';
import vectors from '../../../../../../../core-rs/crates/mainframe-display/src/question_reply_vectors.json';
import { recoverQuestionAnswers } from '@qlan-ro/mainframe-client-core/transcript/tools/markers/question-reply';

it.each(vectors)('recovers $name', ({ questions, reply, expected }) => {
  expect(recoverQuestionAnswers(reply, questions)).toEqual(expected);
});
