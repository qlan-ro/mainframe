/** One of the sidebar's fixed rows: an icon and what it opens or starts. */
import type { ComponentProps, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { RoleLabel } from '../projects/RoleLabel';

interface NavRowProps extends ComponentProps<typeof SidebarMenuButton> {
  icon: LucideIcon;
  label: string;
  /** Whose page it opens. */
  who?: string;
  trailing?: ReactNode;
  action?: ReactNode;
}

export function NavRow({ icon: Icon, label, who, trailing, action, ...props }: NavRowProps) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        className="gap-2.25 pr-2 pl-2.25 text-body group-hover/menu-item:bg-sidebar-accent data-active:bg-chrome-selected data-active:font-normal data-active:hover:bg-chrome-selected"
        {...props}
      >
        <Icon className="text-ink-secondary" />
        <span className="flex min-w-0 flex-1 items-baseline">
          <FadeLabel>{label}</FadeLabel>
          {who && <RoleLabel>{who}</RoleLabel>}
        </span>
        {trailing}
      </SidebarMenuButton>
      {action}
    </SidebarMenuItem>
  );
}
