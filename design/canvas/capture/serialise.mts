// Runs in the page. Reads the window as it looks now into static HTML the canvas runtime can draw.
// It works on a clone and only reads the live DOM, so React carries on and the next state can follow.

export interface Serialised {
  html: string;
  /** Stylesheets the page added at run time (CodeMirror, sonner, Radix), as text. */
  runtimeCss: string[];
}

export async function serialise(input: {
  /** Tells this state's ids apart from those of the board's other states. */
  scope: string;
  aliases: [string, string][];
  links?: Record<string, string>;
}): Promise<Serialised> {
  const { scope, aliases, links } = input;
  const destinations = new Map<Element, string>();
  for (const [selector, name] of Object.entries(links ?? {})) {
    for (const node of document.querySelectorAll(selector)) destinations.set(node, name);
  }
  const ZWSP = '​';
  // Attributes that change on every run (ids) or mean nothing on a board. Ids inside SVG stay: gradients use them.
  const DROP =
    /^(data-testid|data-.*-id|data-state-id|data-conversation|data-(running|work)-turn|data-workspace-(tab|pane)|data-activity-row|aria-(controls|labelledby|describedby|activedescendant)|for|datetime|id|jsaction)$/;

  const isBlock = (node: Node | null): boolean =>
    !node || (node instanceof Element && !/^(inline|contents)/.test(getComputedStyle(node).display));

  /** The canvas runtime drops whitespace-only text, so decide here what each run of whitespace is worth. */
  const whitespace = (text: Text): 'keep' | 'drop' | 'pin' => {
    if (/\S/.test(text.data)) return 'keep';
    const parent = text.parentElement;
    if (!parent || parent.closest('svg')) return 'keep';
    const style = getComputedStyle(parent);
    if (/pre|break-spaces/.test(style.whiteSpace)) return 'pin';
    if (/flex|grid/.test(style.display)) return 'drop';
    return isBlock(text.previousSibling) && isBlock(text.nextSibling) ? 'drop' : 'pin';
  };

  const dataUrl = async (src: string): Promise<string | null> => {
    try {
      const blob = await (await fetch(src)).blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  };

  /** How far a sticky element sits from its place in the flow. */
  const stickyShift = (el: HTMLElement): { x: number; y: number } => {
    const before = el.getBoundingClientRect();
    const inline = el.style.cssText;
    el.style.position = 'relative';
    el.style.inset = 'auto';
    const after = el.getBoundingClientRect();
    el.style.cssText = inline;
    return { x: before.x - after.x, y: before.y - after.y };
  };

  const jobs: Promise<void>[] = [];
  const doomed: ChildNode[] = [];
  const hovered = new Set(document.querySelectorAll(':hover'));
  const focusWithin = new Set(document.querySelectorAll(':focus-within'));

  const copyMedia = (live: Element, copy: Element): boolean => {
    if (live instanceof HTMLImageElement && !live.currentSrc.startsWith('data:') && live.currentSrc) {
      copy.removeAttribute('srcset');
      jobs.push(
        dataUrl(live.currentSrc).then((url) => {
          if (url) copy.setAttribute('src', url);
        }),
      );
    }
    if (live instanceof HTMLCanvasElement && live.width > 0 && live.height > 0) {
      const image = document.createElement('img');
      image.className = live.className;
      image.style.cssText = live.style.cssText;
      image.src = live.toDataURL();
      copy.replaceWith(image);
      return true;
    }
    return false;
  };

  const copyElement = (live: Element, copy: Element): void => {
    for (const name of copy.getAttributeNames()) {
      if (DROP.test(name) && !(name === 'id' && live.closest('svg'))) copy.removeAttribute(name);
    }
    const destination = destinations.get(live);
    if (destination) copy.setAttribute('data-dcb-link', destination);
    if (hovered.has(live)) copy.setAttribute('data-dcb-hover', '');
    if (live.matches(':focus')) copy.setAttribute('data-dcb-focus', '');
    if (live.matches(':focus-visible')) copy.setAttribute('data-dcb-focus-visible', '');
    if (focusWithin.has(live)) copy.setAttribute('data-dcb-focus-within', '');
    if (live instanceof HTMLTextAreaElement) copy.textContent = live.value;
    if (live instanceof HTMLInputElement) {
      if (live.type === 'checkbox' || live.type === 'radio') copy.toggleAttribute('checked', live.checked);
      else copy.setAttribute('value', live.value);
    }
    if (live instanceof HTMLOptionElement) copy.toggleAttribute('selected', live.selected);
    if (copyMedia(live, copy)) return;
    if (!(live instanceof HTMLElement) || !(copy instanceof HTMLElement)) return;
    const style = getComputedStyle(live);
    if (style.position === 'sticky') {
      const shift = stickyShift(live);
      copy.style.position = 'relative';
      copy.style.inset = 'auto';
      if (shift.x) copy.style.left = `${shift.x}px`;
      if (shift.y) copy.style.top = `${shift.y}px`;
    }
    // A clone starts at scroll 0: move each scrolled area's content to where it sits on screen.
    if (live.scrollTop || live.scrollLeft) {
      copy.style.overflow = 'hidden';
      for (const child of copy.children) {
        if (child instanceof HTMLElement) child.style.translate = `${-live.scrollLeft}px ${-live.scrollTop}px`;
      }
    }
  };

  /** React sets attributes in the order they changed, which depends on timing. */
  const sortAttributes = (el: Element): void => {
    const attributes = [...el.attributes].sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const attribute of attributes) el.removeAttributeNode(attribute);
    for (const attribute of attributes) el.setAttributeNode(attribute);
  };

  const walk = (live: Node, copy: Node): void => {
    const pairs = [...live.childNodes].map((child, i) => [child, copy.childNodes[i]!] as const);
    for (const [liveChild, copyChild] of pairs) {
      if (
        liveChild instanceof Comment ||
        (liveChild instanceof Element && /^(SCRIPT|STYLE|LINK)$/.test(liveChild.tagName))
      ) {
        doomed.push(copyChild);
      } else if (liveChild instanceof Text) {
        const verdict = whitespace(liveChild);
        if (verdict === 'drop') doomed.push(copyChild);
        if (verdict === 'pin') (copyChild as Text).data = ZWSP + liveChild.data;
      } else if (liveChild instanceof Element) {
        const hidden =
          liveChild instanceof HTMLElement && liveChild.matches('[hidden], .mf-scrollbar:not([data-visible])');
        if (hidden) {
          doomed.push(copyChild);
          continue;
        }
        walk(liveChild, copyChild);
        copyElement(liveChild, copyChild as Element);
      }
    }
  };

  // The body, not #root: menus, tooltips, dialogs and the scrollbar thumb are portalled beside it.
  const clone = document.body.cloneNode(true) as HTMLElement;
  walk(document.body, clone);
  for (const node of doomed) node.remove();
  await Promise.all(jobs);
  const codeLine = document.querySelector('.cm-line');
  const lineHeight = codeLine ? parseFloat(getComputedStyle(codeLine).lineHeight) : 1;
  for (const el of clone.querySelectorAll<HTMLElement>('*')) {
    // Only the open and close animations read these, and a frame has none.
    if (el.style?.getPropertyValue('--radix-collapsible-measured-width')) {
      for (const name of ['--radix-collapsible-measured-height', 'transition-duration', 'animation-name']) {
        el.style.removeProperty(name);
      }
    }
    // CodeMirror measures its lines in fractions that differ from run to run.
    if (el.closest('.cm-editor') && el.getAttribute('style')) {
      if (el.matches('.cm-gutters')) el.style.minHeight = '';
      if (el.matches('.cm-content')) el.style.flexBasis = '';
      if (el.matches('.cm-mergeSpacer')) {
        el.style.height = `${Math.round(parseFloat(el.style.height || '0') / lineHeight) * lineHeight}px`;
      }
      if (el.style.transform === 'scale(1, 1)') el.style.transform = '';
      el.setAttribute(
        'style',
        el.style.cssText.replace(/\d+\.\d+px/g, (length) => `${Math.round(parseFloat(length))}px`),
      );
    }
    sortAttributes(el);
  }

  const ids = new Map<string, string>();
  const stableId = (id: string): string => {
    if (!ids.has(id)) ids.set(id, `_r_${scope}-${ids.size}_`);
    return ids.get(id)!;
  };

  const runtime = [
    ...[...document.styleSheets].filter((sheet) => sheet.ownerNode instanceof HTMLStyleElement),
    ...document.adoptedStyleSheets,
  ];
  return {
    html: aliases.reduce(
      (html, [from, to]) => html.replaceAll(from, to),
      clone.innerHTML.replace(/_r_[0-9a-z]+_/g, stableId),
    ),
    runtimeCss: runtime.map((sheet) => [...sheet.cssRules].map((rule) => rule.cssText).join('\n')).filter(Boolean),
  };
}
