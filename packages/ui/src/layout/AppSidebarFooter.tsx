import { useReconnectPhase } from '@/app/ConnectionStatusContext';
/** The sidebar's footer (D61, D67), the same under every view: usage, Settings and the account. */
import { lazy, Suspense } from 'react';
import { Settings } from 'lucide-react';
import { AccountButton } from '@/features/daemon/AccountButton';
import { openSettings } from '@/features/settings/open-settings';
import { chordHint } from '@/features/shortcuts/chord-hint';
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
  const chord = chordHint('app.settings');
  return (
    <div data-testid="sidebar-footer" className="flex h-12 shrink-0 items-center gap-1 px-2">
      <div className="min-w-0 flex-1">
        {phase === 'retrying' ? (
          <span role="status" className="text-meta text-muted-foreground">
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
        hint={chord == null ? 'Settings' : `Settings\u00a0\u00a0${chord}`}
        on={inSettings && !onAccount}
        onClick={() => openSettings(onAccount ? 'general' : undefined)}
      >
        <Settings className="size-4" />
      </TitleBarButton>
      <AccountButton selected={inSettings && onAccount} />
    </div>
  );
}
