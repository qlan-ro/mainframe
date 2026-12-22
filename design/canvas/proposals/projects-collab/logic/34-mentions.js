const BOT_TOKEN = '\uFFFC';

function consultText(thread) {
  return thread.coordDraft.replace(/ *\uFFFC */, ' ').trim();
}

function draftText(node) {
  return Array.from(node.childNodes, child => {
    if (child.nodeType === 3) return child.data.replaceAll(BOT_TOKEN, '').replaceAll('\u00a0', ' ');
    if (child.dataset?.directiveType === 'bot') return BOT_TOKEN;
    if (child.tagName === 'BR') return child.nextSibling ? '\n' : '';
    return draftText(child);
  }).join('');
}

function draftOffsets(field) {
  const selection = field.ownerDocument.getSelection();
  if (!selection.rangeCount || !field.contains(selection.anchorNode)) return null;
  const range = selection.getRangeAt(0);
  const before = field.ownerDocument.createRange();
  before.selectNodeContents(field);
  before.setEnd(range.startContainer, range.startOffset);
  const start = draftText(before.cloneContents()).length;
  return { start, end: start + draftText(range.cloneContents()).length };
}

function syncMentionField(field, thread, caret) {
  const [before, after] = thread.coordDraft.split(BOT_TOKEN);
  if (caret != null || draftText(field) !== thread.coordDraft ||
      (field.querySelector('.bot-token')?.title || '') !== (thread.mention?.name || '')) {
    field.replaceChildren(before);
    if (thread.mention) {
      const chip = field.parentElement.querySelector('.token-source .bot-token').cloneNode(true);
      chip.title = thread.mention.name;
      chip.lastElementChild.textContent = thread.mention.name;
      field.append(chip, after || '');
    }
    if (thread.coordDraft.endsWith('\n')) field.append(field.ownerDocument.createElement('br'));
  }
  if (caret == null) return;
  field.focus({ preventScroll: true });
  const selection = field.ownerDocument.getSelection();
  if (caret > before.length) selection.collapse(field.childNodes[2], caret - before.length - 1);
  else selection.collapse(field.firstChild, caret);
}

function botSuggestions(s, who, pid, thread) {
  if (thread.mention || thread.triggerAt == null) return [];
  const bots = visibleBots(s, who, pid);
  const query = thread.coordDraft.slice(thread.triggerAt + 1, thread.triggerEnd).toLowerCase();
  if (!bots.length && !query) return [{ name: 'New bot', create: true }];
  return bots.filter(bot => bot.name.toLowerCase().startsWith(query));
}

function detectBot(thread, position) {
  const match = position && position.start === position.end &&
    thread.coordDraft.slice(0, position.end).match(/(?:^|\s)(@[^@\n]*)$/);
  thread.triggerAt = match && !thread.mention ? position.end - match[1].length : null;
  thread.triggerEnd = position?.end;
  thread.highlight = 0;
}

function mentionKeys(e, options) {
  if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
  const { rows, highlight, choose, dismiss, move, insert, send, thread } = options;
  if (rows.length && ['Enter','Tab','ArrowDown','ArrowUp','Escape'].includes(e.key) && !e.shiftKey) {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') return dismiss();
    if (e.key === 'Enter' || e.key === 'Tab') return choose(rows[highlight]);
    return move(Math.max(0, Math.min(rows.length - 1, highlight + (e.key === 'ArrowDown' ? 1 : -1))));
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    return e.shiftKey ? insert('\n') : send();
  }
  if (!thread.mention || !['Backspace','Delete'].includes(e.key)) return;
  const range = draftOffsets(e.currentTarget);
  if (!range || range.start !== range.end) return;
  const index = range.start - (e.key === 'Backspace' ? 1 : 0);
  if (thread.coordDraft[index] === BOT_TOKEN) {
    e.preventDefault();
    insert('', { start: index, end: index + 1 });
  }
}

function mentionEditor(s, who, pid, b, enabled) {
  const thread = botState(s, who, pid);
  const rows = enabled ? botSuggestions(s, who, pid, thread) : [];
  const highlight = Math.min(thread.highlight || 0, rows.length - 1);
  const render = b.refresh;
  let field;
  const dismiss = () => { if (thread.triggerAt != null) { thread.triggerAt = null; render(); } };
  const move = i => { if (thread.highlight !== i) { thread.highlight = i; render(); } };
  function insert(value, range = draftOffsets(field), bot) {
    const draft = thread.coordDraft;
    const { start, end } = range || { start: draft.length, end: draft.length };
    thread.coordDraft = draft.slice(0, start) + value + draft.slice(end);
    if (!thread.coordDraft.includes(BOT_TOKEN)) thread.mention = null;
    if (bot) thread.mention = bot;
    const caret = start + value.length;
    syncMentionField(field, thread, caret);
    detectBot(thread, { start: caret, end: caret });
    render();
  }
  function choose(bot) {
    const range = { start: thread.triggerAt, end: thread.triggerEnd };
    if (bot.create) { insert('', range); makeBot(s, who, pid); render(); return; }
    insert(BOT_TOKEN, range, bot);
  }
  function input() {
    thread.coordDraft = draftText(field);
    if (!thread.coordDraft.includes(BOT_TOKEN)) thread.mention = null;
    detectBot(thread, draftOffsets(field));
    render();
  }
  const opts = { rows, highlight, choose, dismiss, move, insert, send: b.on('coordSend'), thread };
  return {
    ...mentionEvents(opts, input, el => { field = el; if (el) syncMentionField(el, thread); }),
    enabled: enabled ? 'true' : 'false', empty: !thread.coordDraft, open: !!rows.length,
    start: () => { if (enabled && !thread.mention) insert(thread.coordDraft && !/\s$/.test(thread.coordDraft) ? ' @' : '@'); },
    active: rows.length ? who + '-option-' + highlight : '',
    items: rows.map((bot, i) => ({
      id: who + '-option-' + i, name: bot.name, label: bot.create ? bot.name : '@' + bot.name,
      hint: bot.create ? '' : bot.shared ? 'Shared bot' : 'Private bot',
      selected: i === highlight, hover: () => move(i), pick: () => choose(bot),
    })),
  };
}

function mentionEvents(opts, input, ref) {
  return {
    ref, input, blur: opts.dismiss, hold: e => e.preventDefault(),
    key: e => mentionKeys(e, opts),
    cursor: e => { if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) opts.dismiss(); },
    paste: e => {
      e.preventDefault();
      opts.insert(e.clipboardData.getData('text/plain').replaceAll(BOT_TOKEN, ''));
    },
  };
}
