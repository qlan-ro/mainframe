/**
 * The questionnaire's answers in the CLI's three shapes: `answers` (what the
 * CLI reads), the structured map the daemon saves per tool call, and
 * `annotations` (the notes).
 */
import { describe, expect, it } from 'vitest';
import { assembleAnswers, type AskQuestion } from '../answers';

const QUESTIONS: AskQuestion[] = [
  { question: 'Format?', options: [{ label: 'MP4' }, { label: 'GIF' }] },
  { question: 'Tags?', multiSelect: true, options: [{ label: 'a' }, { label: 'b' }] },
];

describe('assembleAnswers', () => {
  it('answers a single choice with its label and a multi-select with every pick, typed answer last', () => {
    const result = assembleAnswers(QUESTIONS, [
      { options: ['MP4'], other: '', notes: '' },
      { options: ['b'], other: 'a, matte', notes: '' },
    ]);
    expect(result.answers).toEqual({ 'Format?': 'MP4', 'Tags?': ['b', 'a, matte'] });
    expect(result.structured).toEqual({
      'Format?': { options: ['MP4'] },
      'Tags?': { options: ['b'], other: 'a, matte' },
    });
    expect(result.annotations).toEqual({});
  });

  it('answers a single-choice question with the typed text when nothing listed is chosen', () => {
    const result = assembleAnswers(QUESTIONS, [{ options: [], other: 'WebM', notes: '' }]);
    expect(result.answers).toEqual({ 'Format?': 'WebM' });
    expect(result.structured).toEqual({ 'Format?': { options: [], other: 'WebM' } });
  });

  it('leaves a skipped question out of every shape, its note with it', () => {
    const result = assembleAnswers(QUESTIONS, [
      { options: [], other: '', notes: 'ignored without an answer' },
      { options: ['a'], other: '', notes: '' },
    ]);
    expect(result.answers).toEqual({ 'Tags?': ['a'] });
    expect(result.structured).toEqual({ 'Tags?': { options: ['a'] } });
    expect(result.annotations).toEqual({});
  });

  it('sends a note as the CLI annotation and keeps it in the saved answer', () => {
    const result = assembleAnswers(QUESTIONS, [{ options: ['GIF'], other: '', notes: 'loop it' }]);
    expect(result.annotations).toEqual({ 'Format?': { notes: 'loop it' } });
    expect(result.structured).toEqual({ 'Format?': { options: ['GIF'], notes: 'loop it' } });
  });

  it('answers nothing when every question is skipped', () => {
    const result = assembleAnswers(QUESTIONS, [
      { options: [], other: '', notes: '' },
      { options: [], other: '', notes: '' },
    ]);
    expect(result).toEqual({ answers: {}, structured: {}, annotations: {} });
  });
});
