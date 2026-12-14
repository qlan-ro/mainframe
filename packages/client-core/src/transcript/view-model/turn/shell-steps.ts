/** Just enough shell to name a command line by its steps. Nothing is run or expanded. Pure. */

export interface ShellStep {
  readonly words: readonly string[];
  /** Fed by the step before it (`git status | head`): a filter of that step's output. */
  readonly piped: boolean;
}

const WRAPPER = /^(?:\S*\/)?(?:ba|da|k|z)?sh\s+(?:-[a-z]+\s+)*?-[a-z]*c[a-z]*\s+([\s\S]+)$/;

/** `/bin/zsh -lc 'cd a && make'` → `cd a && make`. */
export function unwrapShell(command: string): string {
  let script = command.trim();
  for (let match = WRAPPER.exec(script); match; match = WRAPPER.exec(script)) {
    const inner = shellSteps(match[1]!)?.[0]?.words[0];
    if (inner === undefined) return script;
    script = inner.trim();
  }
  return script;
}

class Splitter {
  readonly steps: ShellStep[] = [];
  private words: string[] = [];
  private word: string | undefined;
  private piped = false;
  private redirect = false;

  add(text: string) {
    this.word = (this.word ?? '') + text;
  }
  get inWord() {
    return this.word !== undefined;
  }
  /** A redirect's own descriptor (`2>`) is no word of the command. */
  startRedirect() {
    if (this.word !== undefined && /^\d+$/.test(this.word)) this.word = undefined;
    this.endWord();
    this.redirect = true;
  }
  endWord() {
    if (this.word === undefined) return;
    if (this.redirect) this.redirect = false;
    else this.words.push(this.word);
    this.word = undefined;
  }
  endStep(pipe: boolean) {
    this.endWord();
    if (this.words.length) this.steps.push({ words: this.words, piped: this.piped });
    this.words = [];
    this.piped = pipe;
  }
}

/** Steps joined by `&&`, `||`, `;`, `&`, `|` or new lines; undefined for heredocs, groups and unclosed quotes. */
export function shellSteps(script: string): ShellStep[] | undefined {
  const out = new Splitter();
  let quote: string | undefined;
  let depth = 0;
  for (let i = 0; i < script.length; i++) {
    const c = script[i]!;
    const next = script[i + 1] ?? '';
    if (quote) {
      if (c === quote) quote = undefined;
      else if (c === '\\' && quote === '"' && /["\\$`\n]/.test(next)) out.add(script[++i]!);
      else out.add(c);
    } else if (depth) {
      out.add(c);
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (c === '"' || c === "'") quote = c;
    } else if (c === '"' || c === "'") {
      quote = c;
      out.add('');
    } else if (c === '\\') {
      if (next !== '\n') out.add(next);
      i++;
    } else if (c === '$' && next === '(') {
      out.add('$(');
      depth = 1;
      i++;
    } else if (c === '`' || ('(){}'.includes(c) && !out.inWord) || (c === '<' && next === '<')) {
      return undefined;
    } else if (c === '#' && !out.inWord) {
      const end = script.indexOf('\n', i);
      i = end < 0 ? script.length : end - 1;
    } else if (c === ' ' || c === '\t') {
      out.endWord();
    } else if (c === '\n' || c === ';') {
      out.endStep(false);
    } else if (c === '>' || c === '<' || (c === '&' && next === '>')) {
      out.startRedirect();
      while ('>&'.includes(script[i + 1] ?? '-')) i++;
    } else if (c === '&' || c === '|') {
      if (next === c || (c === '|' && next === '&')) i++;
      out.endStep(c === '|' && next !== '|');
    } else {
      out.add(c);
    }
  }
  if (quote || depth) return undefined;
  out.endStep(false);
  return out.steps;
}
