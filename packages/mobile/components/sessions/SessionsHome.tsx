import { useCallback, useMemo, useState } from 'react';
import { View, Pressable, FlatList, RefreshControl } from 'react-native';
import { Text, TextInput } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from 'nativewind';
import { Search, Plus, PlayCircle, Archive, FileText } from 'lucide-react-native';
import { MV_DARK, MV_LIGHT, MV_TAB_BAR_CLEARANCE } from '../../theme/tokens';
import { NavBar } from '../ui/nav-bar';
import { Spin } from '../ui/spin';
import { Menu } from '../ui/menu';
import type { SessionRowVM } from '../SessionRow';
import { FilterPills } from '../FilterPills';
import { DaemonSelectorCard } from '../daemon/DaemonSelectorCard';
import { SessionListRow } from './SessionListRow';
import { SessionListControls, type SessionListControlProps } from './SessionListControls';
import type { MobileSessionGroup } from '../../lib/session-list';
import { visibleRows } from '../../lib/session-tree';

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
  refreshing: boolean;
  onRefresh: () => void;
  onSessionPress: (id: string) => void;
  onArchive: (id: string, close: () => void) => void;
  onOpenSandbox: (id: string) => void;
  onNewSession: () => void;
  onRename?: (id: string) => void;
  onOpenDaemonSheet?: () => void;
  canCreate: boolean;
  testID?: string;
}

const CHROME_BTN = 30;

function groupRows(group: string, sessions: SessionRowVM[], expanded: ReadonlySet<string>, searching: boolean) {
  const open = searching ? new Set(sessions.map((session) => session.id)) : expanded;
  const rows = visibleRows(sessions, open);
  return rows.map((session, index) => ({
    session,
    group,
    header: index === 0 ? group : undefined,
    last: index === rows.length - 1,
    expanded: open.has(session.id),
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
  refreshing,
  onRefresh,
  onSessionPress,
  onArchive,
  onOpenSandbox,
  onNewSession,
  onRename,
  onOpenDaemonSheet,
  canCreate,
  testID = 'sessions-home',
}: SessionsHomeProps) {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const [searchOpen, setSearchOpen] = useState(false);
  const [menu, setMenu] = useState<{ id: string; pageY: number; temporary?: boolean } | null>(null);
  const [expandedTasks, setExpandedTasks] = useState<ReadonlySet<string>>(new Set());

  const toggleTasks = useCallback(
    (id: string) =>
      setExpandedTasks((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    [],
  );

  const openMenu = useCallback(
    (id: string, pageY: number, temporary?: boolean) => setMenu({ id, pageY, temporary }),
    [],
  );
  const searching = search.trim().length > 0;
  const rows = useMemo(
    () =>
      (
        groups ?? [
          { label: 'Active', rows: activeSessions ?? [] },
          { label: 'Recent', rows: recentSessions ?? [] },
        ]
      ).flatMap(({ label, rows }) => groupRows(label, rows, expandedTasks, searching)),
    [groups, activeSessions, recentSessions, expandedTasks, searching],
  );

  const renderRow = useCallback(
    ({ item }: { item: ListRow }) => (
      <SessionListRow
        session={item.session}
        header={item.header}
        last={item.last}
        expanded={item.expanded}
        groupTestID={`${testID}-group-${item.group.toLowerCase()}`}
        onPress={onSessionPress}
        onLongPress={openMenu}
        onArchive={onArchive}
        onToggle={toggleTasks}
      />
    ),
    [testID, onSessionPress, openMenu, onArchive, toggleTasks],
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
          onPress={() => setSearchOpen((v) => !v)}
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
              placeholder="Search sessions..."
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
        contentContainerStyle={{ paddingTop: 12, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.accent} />}
        ListEmptyComponent={
          loading ? (
            <View testID={`${testID}-loading`} className="items-center justify-center" style={{ paddingTop: 96 }}>
              <Spin size={22} testID={`${testID}-loading-spinner`} />
            </View>
          ) : (
            <View testID={`${testID}-empty`} className="items-center justify-center" style={{ paddingTop: 96, gap: 6 }}>
              <Text className="text-mv-16 font-semibold text-mv-text">No sessions yet</Text>
              <Text className="text-mv-14 text-mv-text-3">
                {canCreate ? 'Tap + to start one.' : 'Add a project to get started.'}
              </Text>
            </View>
          )
        }
      />

      <Menu
        testID={`${testID}-menu`}
        visible={menu !== null}
        anchorPageY={menu?.pageY ?? 0}
        onClose={() => setMenu(null)}
        rows={[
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
            label: 'Open in Sandbox',
            icon: <PlayCircle size={18} color={t.text3} />,
            onPress: () => {
              if (menu) onOpenSandbox(menu.id);
            },
          },
          { label: '', sep: true },
          {
            label: menu?.temporary ? 'Discard' : 'Archive',
            danger: true,
            icon: <Archive size={18} color={t.red} />,
            onPress: () => {
              if (menu) onArchive(menu.id, () => {});
            },
          },
        ]}
      />
    </View>
  );
}
