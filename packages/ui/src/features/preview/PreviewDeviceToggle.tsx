import { useLayoutEffect, useRef, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Device = 'mobile' | 'desktop';

export function PreviewDeviceToggle({ device, onChange }: { device: Device; onChange: (device: Device) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [width, setWidth] = useState(390);
  useLayoutEffect(() => {
    const panel = ref.current?.parentElement;
    if (!panel) return;
    const observer = new ResizeObserver(() => setWidth(Math.min(390, panel.clientWidth || 390)));
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);
  const phone = device === 'mobile';
  return (
    <Button
      ref={ref}
      size="xs"
      variant="ghost"
      className={phone ? 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary' : undefined}
      data-testid="preview-device-mobile"
      aria-label="Phone view"
      aria-pressed={phone}
      onClick={() => onChange(phone ? 'desktop' : 'mobile')}
    >
      <Smartphone />
      {phone && width}
    </Button>
  );
}
