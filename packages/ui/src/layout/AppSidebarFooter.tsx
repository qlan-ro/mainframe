import { useReconnectPhase } from '@/app/ConnectionStatusContext';
/** The sidebar's footer (D61, D67), the same under every view: usage, Settings and the account. */
import { lazy, Suspense } from 'react';
import { Settings } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { AccountButton } from '@/features/daemon/AccountButton';
import { openSettings } from '@/features/settings/open-settings';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';
import { TitleBarButton } from './TitleBarButton';

const UsagePill = lazy(() => import('@/features/quota/UsagePill').then((m) => ({ default: m.UsagePill })));

export function AppSidebarFooter() {
  const phase = useReconnectPhase();
  const painted = useAfterFirstPaint();
  const inSettings = useUiPrefs((s) => s.sidebarView === 'settings');
  const onAccount = useSettingsStore((s) => s.activeTab === 'account');
  return (
    <div data-testid="sidebar-footer" className="flex h-12 shrink-0 items-center gap-1 px-2">
      <div className="min-w-0 flex-1">
        {phase === 'retrying' ? (
          <span role="status" className="flex items-center gap-1.5 px-1.5 text-meta text-muted-foreground">
            <Spinner aria-hidden className="size-3.5" />
            Reconnecting…
          </span>
        ) : (
          painted && (
            <Suspense fallback={null}>
              <UsagePill />
            </Suspense>
          )
        )}
      </div>
      <TitleBarButton
        testId="sidebar-settings"
        label="Settings"
        shortcut="app.settings"
        side="top"
        on={inSettings && !onAccount}
        onClick={() => openSettings(onAccount ? 'general' : undefined)}
      >
        <Settings className="size-4" />
      </TitleBarButton>
      <AccountButton selected={inSettings && onAccount} />
    </div>
  );
}
