import type { ComponentProps } from 'react';
import { Smartphone } from 'lucide-react';
import type { PreviewHandle } from '@qlan-ro/mainframe-types';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { TabMenu } from '@/features/workspace-tab/FileMenu';
import { TabTool } from '@/features/workspace-tab/TabButtons';
import { TabFrame } from '@/features/workspace-tab/TabFrame';
import type { Pointing } from '@/features/workspace-tab/use-pointing';
import { PreviewUrlBar } from './PreviewUrlBar';
import type { Device } from './use-phone-width';

interface PageFrameProps extends Pick<
  ComponentProps<typeof TabFrame>,
  'testId' | 'facts' | 'end' | 'foot' | 'children'
> {
  address: Omit<ComponentProps<typeof PreviewUrlBar>, 'handle'>;
  handle: PreviewHandle | null;
  device: Device;
  onDeviceChange: (device: Device) => void;
  pointing: Pointing;
  /** Rows of the … menu before the one every page has. */
  menu?: React.ReactNode;
}

const HINT = 'Click an element or drag over an area. ↵ takes the whole page, esc ends.';

/** The two lines around a web page: its address and buttons above, what is known of it below. */
export function PageFrame({ address, handle, device, onDeviceChange, pointing, menu, ...frame }: PageFrameProps) {
  const off = handle ? undefined : address.enabled ? 'No page is open yet' : 'Start the server first';
  const phone = device === 'mobile';
  return (
    <TabFrame
      {...frame}
      pointing={pointing}
      comment={{ off, hint: `Comment. ${HINT}` }}
      capture={{ off, hint: `Capture. ${HINT}` }}
      tools={
        <>
          <PreviewUrlBar {...address} handle={handle} />
          <TabTool
            icon={Smartphone}
            label="Phone view"
            testId="preview-device-mobile"
            on={phone}
            onClick={() => onDeviceChange(phone ? 'desktop' : 'mobile')}
          />
        </>
      }
      menu={
        <TabMenu testId="page-menu">
          {menu}
          <DropdownMenuItem
            data-testid="preview-url-clear-cache"
            disabledReason={off ?? (handle?.clearCache ? undefined : 'This page doesn’t support it')}
            onSelect={() => {
              handle?.clearCache?.().catch((error: unknown) => console.warn('[preview] clear saved data', error));
            }}
          >
            Clear saved data and reload
          </DropdownMenuItem>
        </TabMenu>
      }
    />
  );
}
