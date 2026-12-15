// Zero-innerHTML DOM markdown renderer for the early-boot transcript.
// Handles fenced code blocks, headings, lists, blockquotes, paragraphs, and inline formatting.

const INLINE_RE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\))/g;

function appendInline(parent: Node, text: string): void {
  let cursor = 0;
  INLINE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_RE.exec(text)) !== null) {
    if (match.index > cursor) {
      parent.appendChild(document.createTextNode(text.slice(cursor, match.index)));
    }
    const token = match[0];
    if (token.startsWith('`')) {
      const code = document.createElement('code');
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    } else if (token.startsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = token.slice(2, -2);
      parent.appendChild(strong);
    } else if (token.startsWith('*')) {
      const em = document.createElement('em');
      em.textContent = token.slice(1, -1);
      parent.appendChild(em);
    } else if (match[2] && match[3]) {
      const a = document.createElement('a');
      a.href = match[3];
      a.textContent = match[2];
      a.rel = 'noopener noreferrer';
      parent.appendChild(a);
    }
    cursor = match.index + token.length;
  }
  if (cursor < text.length) {
    parent.appendChild(document.createTextNode(text.slice(cursor)));
  }
}

function buildCodeBlock(lang: string, lines: string[]): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'my-2 overflow-hidden rounded-[8px] border border-border bg-muted/40';
  if (lang) {
    const header = document.createElement('div');
    header.className = 'border-b border-border/60 px-3 py-1 font-mono text-xs text-muted-foreground';
    header.textContent = lang;
    wrapper.appendChild(header);
  }
  const pre = document.createElement('pre');
  pre.className = 'overflow-x-auto p-3 font-mono text-sm leading-relaxed';
  const code = document.createElement('code');
  code.textContent = lines.join('\n');
  pre.appendChild(code);
  wrapper.appendChild(pre);
  return wrapper;
}

function appendParagraph(container: HTMLElement, lines: string[]): void {
  if (lines.length === 0) return;
  const p = document.createElement('p');
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) p.appendChild(document.createTextNode(' '));
    appendInline(p, lines[i]!);
  }
  container.appendChild(p);
}

function appendList(container: HTMLElement, ordered: boolean, items: string[]): void {
  if (items.length === 0) return;
  const list = document.createElement(ordered ? 'ol' : 'ul');
  for (const item of items) {
    const li = document.createElement('li');
    appendInline(li, item);
    list.appendChild(li);
  }
  container.appendChild(list);
}

export function renderMarkdownInto(container: HTMLElement, source: string): void {
  const lines = source.split('\n');
  let i = 0;
  let para: string[] = [];

  const flushPara = () => {
    appendParagraph(container, para);
    para = [];
  };

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      flushPara();
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      container.appendChild(buildCodeBlock(lang, codeLines));
      continue;
    }

    if (trimmed === '') {
      flushPara();
      i++;
      continue;
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (heading) {
      flushPara();
      const tag = `h${heading[1]!.length}` as 'h1' | 'h2' | 'h3' | 'h4';
      const el = document.createElement(tag);
      appendInline(el, heading[2]!);
      container.appendChild(el);
      i++;
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      flushPara();
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^[-*+]\s+/, ''));
        i++;
      }
      appendList(container, false, items);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      flushPara();
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      appendList(container, true, items);
      continue;
    }

    if (trimmed.startsWith('> ')) {
      flushPara();
      const quote = document.createElement('blockquote');
      const qLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('> ')) {
        qLines.push(lines[i]!.trim().slice(2));
        i++;
      }
      appendParagraph(quote, qLines);
      container.appendChild(quote);
      continue;
    }

    para.push(trimmed);
    i++;
  }
  flushPara();
}
