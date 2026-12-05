/**
 * The questionnaire's answers in the CLI's two shapes: `answers` (what the
 * CLI reads) and the structured map the daemon saves per tool call. No note
 * travels with them: the owner writes notes in "Other".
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
      { options: ['MP4'], other: '' },
      { options: ['b'], other: 'a, matte' },
    ]);
    expect(result.answers).toEqual({ 'Format?': 'MP4', 'Tags?': ['b', 'a, matte'] });
    expect(result.structured).toEqual({
      'Format?': { options: ['MP4'] },
      'Tags?': { options: ['b'], other: 'a, matte' },
    });
    expect(Object.keys(result)).toEqual(['answers', 'structured']);
  });

  it('answers a single-choice question with the typed text when nothing listed is chosen', () => {
    const result = assembleAnswers(QUESTIONS, [{ options: [], other: 'WebM' }]);
    expect(result.answers).toEqual({ 'Format?': 'WebM' });
    expect(result.structured).toEqual({ 'Format?': { options: [], other: 'WebM' } });
  });

  it('leaves a skipped question out of every shape', () => {
    const result = assembleAnswers(QUESTIONS, [
      { options: [], other: '' },
      { options: ['a'], other: '' },
    ]);
    expect(result.answers).toEqual({ 'Tags?': ['a'] });
    expect(result.structured).toEqual({ 'Tags?': { options: ['a'] } });
  });

  it('carries a note written in "Other" as the typed answer', () => {
    const result = assembleAnswers(QUESTIONS, [{ options: ['GIF'], other: 'loop it' }]);
    expect(result.answers).toEqual({ 'Format?': 'GIF' });
    expect(result.structured).toEqual({ 'Format?': { options: ['GIF'], other: 'loop it' } });
  });

  it('answers nothing when every question is skipped', () => {
    const result = assembleAnswers(QUESTIONS, [
      { options: [], other: '' },
      { options: [], other: '' },
    ]);
    expect(result).toEqual({ answers: {}, structured: {} });
  });

  it('keys a question that has a Codex id by that id, so twin questions keep apart', () => {
    const twins: AskQuestion[] = [
      { id: 'deploy_env', question: 'Which environment?', options: [{ label: 'Staging' }, { label: 'Prod' }] },
      { id: 'test_env', question: 'Which environment?', options: [{ label: 'Staging' }, { label: 'Prod' }] },
    ];
    const both = assembleAnswers(twins, [
      { options: ['Prod'], other: '' },
      { options: ['Staging'], other: '' },
    ]);
    expect(both.answers).toEqual({ deploy_env: 'Prod', test_env: 'Staging' });
    expect(both.structured).toEqual({
      deploy_env: { options: ['Prod'] },
      test_env: { options: ['Staging'] },
    });
    const skippedFirst = assembleAnswers(twins, [
      { options: [], other: '' },
      { options: ['Prod'], other: '' },
    ]);
    expect(skippedFirst.answers).toEqual({ test_env: 'Prod' });
    expect(skippedFirst.structured).toEqual({ test_env: { options: ['Prod'] } });
  });
});
