/**
 * A picture of a part of the app's own window. The web view can't photograph itself, and WebKit
 * refuses to read back an SVG with HTML in it, so the elements are painted one by one.
 */
interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

const SCALE = 2;
const CLEAR = /^(transparent|rgba\(.*, ?0\))$/;

const meets = (box: DOMRect, area: DOMRect) =>
  box.width > 0 &&
  box.height > 0 &&
  box.right > area.left &&
  box.left < area.right &&
  box.bottom > area.top &&
  box.top < area.bottom;

function paintBox(context: CanvasRenderingContext2D, style: CSSStyleDeclaration, box: DOMRect) {
  if (!CLEAR.test(style.backgroundColor)) {
    context.fillStyle = style.backgroundColor;
    context.beginPath();
    context.roundRect(box.left, box.top, box.width, box.height, parseFloat(style.borderTopLeftRadius) || 0);
    context.fill();
  }
  const sides = [
    ['Top', box.left, box.top, box.width, 0],
    ['Bottom', box.left, box.bottom, box.width, 0],
    ['Left', box.left, box.top, 0, box.height],
    ['Right', box.right, box.top, 0, box.height],
  ] as const;
  for (const [side, x, y, width, height] of sides) {
    const size = parseFloat(style[`border${side}Width`]);
    if (!size || style[`border${side}Style`] === 'none' || CLEAR.test(style[`border${side}Color`])) continue;
    context.fillStyle = style[`border${side}Color`];
    context.fillRect(side === 'Right' ? x - size : x, side === 'Bottom' ? y - size : y, width || size, height || size);
  }
}

/** The text of a node, cut where the page breaks it into lines. */
function linesOf(node: Text) {
  const range = document.createRange();
  const lines: { text: string; box: DOMRect }[] = [];
  for (let at = 0; at < node.data.length; at++) {
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const box = range.getClientRects()[0];
    if (!box) continue;
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.box.top - box.top) < 2) {
      line.text += node.data[at];
      line.box = new DOMRect(line.box.x, line.box.y, box.right - line.box.x, line.box.height);
    } else lines.push({ text: node.data[at]!, box });
  }
  return lines;
}

function paintText(context: CanvasRenderingContext2D, node: Text, style: CSSStyleDeclaration, area: DOMRect) {
  const whole = document.createRange();
  whole.selectNodeContents(node);
  if (!meets(whole.getBoundingClientRect(), area)) return;
  context.fillStyle = style.color;
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  context.textBaseline = 'alphabetic';
  for (const { text, box } of linesOf(node)) {
    if (!meets(box, area)) continue;
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = context.measureText(text);
    context.fillText(text.replace(/\s/g, ' '), box.left, box.top + (box.height - up - down) / 2 + up, box.width + 1);
  }
}

async function paintPicture(context: CanvasRenderingContext2D, element: Element, box: DOMRect) {
  if (element instanceof HTMLImageElement && element.naturalWidth === 0) return;
  if (element instanceof HTMLCanvasElement || element instanceof HTMLImageElement) {
    context.drawImage(element, box.left, box.top, box.width, box.height);
    return;
  }
  const copy = element.cloneNode(true) as SVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', `${box.width}`);
  copy.setAttribute('height', `${box.height}`);
  copy.style.color = getComputedStyle(element).color;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(copy.outerHTML)}`;
  await image.decode();
  context.drawImage(image, box.left, box.top, box.width, box.height);
}

async function paint(context: CanvasRenderingContext2D, element: Element, area: DOMRect, skip: Element) {
  if (element === skip) return;
  const style = getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return;
  const box = element.getBoundingClientRect();
  const clips = style.overflowX !== 'visible' || style.overflowY !== 'visible';
  if (clips && !meets(box, area)) return;
  context.save();
  context.globalAlpha *= parseFloat(style.opacity);
  if (style.display !== 'contents' && meets(box, area)) paintBox(context, style, box);
  if (clips) {
    context.beginPath();
    context.rect(box.left, box.top, box.width, box.height);
    context.clip();
  }
  if (element.matches('img, canvas, svg')) {
    if (meets(box, area)) {
      await paintPicture(context, element, box).catch((error: unknown) =>
        console.warn('[workspace-tab] left a picture out of the capture', error),
      );
    }
  } else {
    for (const child of element.childNodes) {
      if (child instanceof Text) paintText(context, child, style, area);
      else if (child instanceof Element) await paint(context, child, area, skip);
    }
  }
  context.restore();
}

/** The colour behind an element that has none of its own. */
function groundOf(element: Element): string {
  const { backgroundColor } = getComputedStyle(element);
  return CLEAR.test(backgroundColor) && element.parentElement ? groundOf(element.parentElement) : backgroundColor;
}

/** `region` is measured from the element's corner. `skip` is left out, for what covers the element meanwhile. */
export async function paintRegion(root: HTMLElement, region: Area, skip: Element): Promise<string> {
  const corner = root.getBoundingClientRect();
  const area = new DOMRect(corner.left + region.left, corner.top + region.top, region.width, region.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(area.width * SCALE);
  canvas.height = Math.round(area.height * SCALE);
  const context = canvas.getContext('2d');
  if (!context || !canvas.width || !canvas.height) throw new Error('Nothing to draw on');
  context.scale(SCALE, SCALE);
  context.fillStyle = groundOf(root);
  context.fillRect(0, 0, area.width, area.height);
  context.translate(-area.left, -area.top);
  await paint(context, root, area, skip);
  return canvas.toDataURL('image/png');
}
