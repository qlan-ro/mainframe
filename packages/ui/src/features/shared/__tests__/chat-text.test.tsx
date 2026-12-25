import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Segmented } from '@/components/ui/segmented';
import { useChatTextEffect, useChatTextSetting } from '../chat-text';

function Control() {
  useChatTextEffect();
  const { label, options, current, onSelect } = useChatTextSetting();
  return <Segmented label={label} options={options} value={current} onChange={onSelect} />;
}

it('keeps the selection in sync with global shortcuts and leaves typing alone', () => {
  render(<Control />);
  const selected = (label: string) => expect(screen.getByText(label)).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(screen.getByText('Large'));
  fireEvent.keyDown(document, { key: '-' });
  selected('Large');
  fireEvent.keyDown(document, { key: '+', metaKey: true });
  selected('Larger');
  fireEvent.keyDown(document, { key: '-', metaKey: true });
  selected('Large');
  fireEvent.keyDown(document, { key: '0', metaKey: true });
  selected('Normal');
});
