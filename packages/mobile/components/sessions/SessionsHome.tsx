import { togglePin } from '../../lib/archive-session';
import { lazy, Suspense } from 'react';
import { useCallback, useMemo, useState } from 'react';
import { View, Pressable, FlatList, RefreshControl } from 'react-native';
import { Text, TextInput } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUniwind } from 'uniwind';
import { Search, Plus, PlayCircle, Archive, FileText, Pin, PinOff } from 'lucide-react-native';
import { MV_DARK, MV_LIGHT, MV_TAB_BAR_CLEARANCE } from '../../theme/tokens';
import { NavBar } from '../ui/nav-bar';
import { Menu } from '../ui/menu';
import type { SessionRowVM } from '../SessionRow';
import { FilterPills } from '../FilterPills';
import { DaemonSelectorCard } from '../daemon/DaemonSelectorCard';
import { SessionsEmpty } from './SessionsEmpty';
import { SessionListRow } from './SessionListRow';
import { SessionListControls, type SessionListControlProps } from './SessionListControls';
import type { MobileSessionGroup } from '../../lib/session-list';

const AnswerSheet = lazy(() => import('./AnswerSheet').then((m) => ({ default: m.AnswerSheet })));
export interface SessionsHomeProps {
  activeSessions?: SessionRowVM[];
  recentSessions?: SessionRowVM[];
  groups?: MobileSessionGroup[];
  listControls?: SessionListControlProps;
  projectFilters?: string[];
  activeFilter?: string;
  onFilterChange: (filter: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
  loading?: boolean;
  failed?: boolean;
  filtered?: boolean;
  onClearFilters?: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  onOlder?: (() => void) | undefined;
  onSessionPress: (id: string) => void;
  onArchive: (id: string, close: () => void) => void;
  onOpenSandbox: (id: string) => void;
  onNewSession: () => void;
  onRename?: (id: string) => void;
  onOpenDaemonSheet?: () => void;
  canCreate: boolean;
  paired?: boolean;
  testID?: string;
}

const CHROME_BTN = 30;

function groupRows(group: string, sessions: SessionRowVM[]) {
  return sessions.map((session, index) => ({
    session,
    group,
    header: index === 0 ? group : undefined,
    last: index === sessions.length - 1,
  }));
}

type ListRow = ReturnType<typeof groupRows>[number];
const rowKey = (row: ListRow) => row.session.id;

export function SessionsHome({
  activeSessions,
  recentSessions,
  groups,
  listControls,
  projectFilters = [],
  activeFilter = '',
  onFilterChange,
  search,
  onSearchChange,
  loading,
  failed,
  filtered,
  onClearFilters,
  refreshing,
  onRefresh,
  onOlder,
  onSessionPress,
  onArchive,
  onOpenSandbox,
  onNewSession,
  onRename,
  onOpenDaemonSheet,
  canCreate,
  paired = true,
  testID = 'sessions-home',
}: SessionsHomeProps) {
  const insets = useSafeAreaInsets();
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const [searchOpen, setSearchOpen] = useState(false);
  const toggleSearch = () => {
    // A closed box that still searched would hide sessions with nothing to say why.
    if (searchOpen) onSearchChange('');
    setSearchOpen(!searchOpen);
  };
  const [answer, setAnswer] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; pageY: number; temporary?: boolean } | null>(null);
  const openMenu = useCallback(
    (id: string, pageY: number, temporary?: boolean) => setMenu({ id, pageY, temporary }),
    [],
  );
  const rows = useMemo(
    () =>
      (
        groups ?? [
          { label: 'Active', rows: activeSessions ?? [] },
          { label: 'Recent', rows: recentSessions ?? [] },
        ]
      ).flatMap(({ label, rows }) => groupRows(label, rows)),
    [groups, activeSessions, recentSessions],
  );

  const menuPinned = rows.some(({ session }) => session.id === menu?.id && session.pinned);
  const MenuPin = menuPinned ? PinOff : Pin;

  const renderRow = useCallback(
    ({ item }: { item: ListRow }) => (
      <SessionListRow
        session={item.session}
        header={item.header}
        last={item.last}
        groupTestID={`${testID}-group-${item.group.toLowerCase()}`}
        onPress={onSessionPress}
        onLongPress={openMenu}
        onAnswer={setAnswer}
        onArchive={onArchive}
      />
    ),
    [testID, onSessionPress, openMenu, onArchive],
  );

  return (
    <View testID={testID} className="flex-1 bg-mv-window-bg">
      <NavBar large title="Sessions" />

      <View
        style={{ position: 'absolute', top: insets.top, right: 16, height: 44, zIndex: 12 }}
        className="flex-row items-center"
      >
        <Pressable
          testID={`${testID}-search-btn`}
          accessibilityRole="button"
          accessibilityLabel={searchOpen ? 'Close search' : 'Search sessions'}
          accessibilityState={{ expanded: searchOpen }}
          onPress={toggleSearch}
          hitSlop={7}
          style={{
            width: CHROME_BTN,
            height: CHROME_BTN,
            borderRadius: CHROME_BTN / 2,
            backgroundColor: t.chipBg,
            marginRight: 8,
          }}
          className="items-center justify-center"
        >
          <Search size={17} color={t.text2} />
        </Pressable>
        {canCreate ? (
          <Pressable
            testID={`${testID}-new-btn`}
            accessibilityRole="button"
            accessibilityLabel="New session"
            onPress={onNewSession}
            hitSlop={7}
            style={{ width: CHROME_BTN, height: CHROME_BTN, borderRadius: CHROME_BTN / 2, backgroundColor: t.accent }}
            className="items-center justify-center"
          >
            <Plus size={17} color={MV_LIGHT.onAccent} />
          </Pressable>
        ) : null}
      </View>

      {onOpenDaemonSheet ? (
        <DaemonSelectorCard testID={`${testID}-daemon-selector`} onPress={onOpenDaemonSheet} />
      ) : null}

      {searchOpen ? (
        <View className="px-4 pt-2">
          <View
            className="flex-row items-center rounded-r11 border-hairline border-mv-border bg-mv-content px-3.5"
            style={{ minHeight: 40, gap: 8 }}
          >
            <Search size={17} color={t.text3} />
            <TextInput
              testID={`${testID}-search-input`}
              autoFocus
              className="flex-1 text-mv-text"
              style={{ fontSize: 16, paddingVertical: 9 }}
              accessibilityLabel="Search sessions"
              autoCorrect={false}
              returnKeyType="search"
              clearButtonMode="while-editing"
              placeholder="Search sessions…"
              placeholderTextColor={t.text3}
              value={search}
              onChangeText={onSearchChange}
            />
          </View>
        </View>
      ) : null}

      {listControls ? (
        <SessionListControls {...listControls} onScope={onFilterChange} />
      ) : projectFilters.length > 1 ? (
        <View className="pt-2.5">
          <FilterPills filters={projectFilters} active={activeFilter} onSelect={onFilterChange} scrollable />
        </View>
      ) : null}

      <FlatList
        data={rows}
        keyExtractor={rowKey}
        renderItem={renderRow}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingTop: 12, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.accent} />}
        ListFooterComponent={
          onOlder ? (
            <Pressable
              accessibilityRole="button"
              disabled={refreshing}
              testID="sessions-load-more"
              onPress={onOlder}
              className="min-h-11 items-center py-4"
            >
              <Text className="text-mv-16 text-mv-text">{refreshing ? 'Loading…' : 'Load older sessions'}</Text>
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={
          <SessionsEmpty
            {...{ loading, failed, filtered, canCreate, paired, onClearFilters, testID }}
            onRetry={onRefresh}
          />
        }
      />

      {answer && (
        <Suspense>
          <AnswerSheet
            key={answer}
            id={answer}
            rows={rows.map((r) => r.session)}
            select={setAnswer}
            open={onSessionPress}
          />
        </Suspense>
      )}
      <Menu
        testID={`${testID}-menu`}
        visible={menu !== null}
        anchorPageY={menu?.pageY ?? 0}
        onClose={() => setMenu(null)}
        rows={[
          ...(menu && !menu.temporary
            ? [
                {
                  label: menuPinned ? 'Unpin' : 'Pin',
                  icon: <MenuPin size={18} color={t.text3} />,
                  onPress: () => togglePin(menu.id),
                },
              ]
            : []),
          ...(onRename && !menu?.temporary
            ? [
                {
                  label: 'Rename',
                  icon: <FileText size={18} color={t.text3} />,
                  onPress: () => {
                    if (menu) onRename(menu.id);
                  },
                },
              ]
            : []),
          {
            label: 'Open in sandbox',
            icon: <PlayCircle size={18} color={t.text3} />,
            onPress: () => {
              if (menu) onOpenSandbox(menu.id);
            },
          },
          { label: '', sep: true },
          {
            label: menu?.temporary ? 'Discard' : 'Archive',
            danger: menu?.temporary,
            icon: <Archive size={18} color={menu?.temporary ? t.red : t.text3} />,
            onPress: () => {
              if (menu) onArchive(menu.id, () => {});
            },
          },
        ]}
      />
    </View>
  );
}
