import { render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { paintRegion } from '../paint-region';

afterEach(() => vi.restoreAllMocks());

it('leaves out a picture that can’t be drawn and keeps the rest', async () => {
  const drawn: unknown[] = [];
  const drawImage = (picture: HTMLElement) => {
    if (picture.id === 'broken') throw new DOMException('The image is broken', 'InvalidStateError');
    drawn.push(picture.id);
  };
  const context = new Proxy({ drawImage }, { get: (own, key) => (key in own ? own.drawImage : () => undefined) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.id === 'empty' ? 0 : 10;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 10, 10));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { container } = render(
    <>
      <img id="broken" alt="" />
      <img id="empty" alt="" />
      <img id="fine" alt="" />
    </>,
  );

  const area = { left: 0, top: 0, width: 10, height: 10 };
  await expect(paintRegion(container, area, document.createElement('i'))).resolves.toMatch(/^data:image/);
  expect(drawn).toEqual(['fine']);
  expect(warn).toHaveBeenCalledOnce();
});
