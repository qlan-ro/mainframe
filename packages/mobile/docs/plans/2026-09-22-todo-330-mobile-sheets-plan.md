# Plan: todo #330, sheet sizing/scrolling and composer image paste

Branch `todo/330-mobile-sheets` off `origin/main` 4a567da. Contract: the todo's Agent Brief plus the two `## Feedback` sections. Compat is out of scope. The model picker's `'88%'` height has the same cause as the clipping sheets. Nothing changes in the parent repo, and no changeset is needed (this repo has none).

## Goal

1. **Sheet contract.** The shared `Sheet` sizes to its content and stops at one maximum. Bodies that can overflow scroll inside the library's own scroll view. The composer's drill-down host animates between per-view heights without remounting.
2. **Image paste.** The attachment sheet offers a Paste tile only when the clipboard holds an image. Reading the clipboard happens only on that tap. The always-on clipboard listener is removed.

These are two independent commits in one PR, shipped as two task groups.

## Size

This is the long form. Group 1 touches the primitive, both mocks and about 14 consumers, and adds two test files, for roughly 250 source lines plus 250 test lines. Group 2 adds a hook, a tile and two test files, and removes the listener, for roughly 80 source lines plus 130 test lines. Each group is one TDD pass: tests first, then implementation.

## Current code (verified at 4a567da)

- `components/ui/sheet.tsx`: `height?: number | string` (:14), default 360 (:24), used as the only snap point (:27, :67), `enableDynamicSizing={false}` (:68). The handle and background are inline arrow components (:72-79), so they get a new component type on every render. The body is wrapped in `BottomSheetView className="flex-1 pb-[30px]"` (:81).
- `components/chat/composer/ComposerSheets.tsx`: `HEIGHTS = { model: '88%', perm: 400, features: 420 }` (:17). One `Sheet` stays mounted and swaps bodies by `view` (:27-34).
- `ModelSheet.tsx` :42-43/:97, `FeaturesSheet.tsx` :22-27/:52 and `PermissionSheet.tsx` :19-24/:43 each render `SheetTitle` followed by their own `BottomSheetScrollView`.
- `components/daemon/DaemonSheet.tsx`: the two-height hack `servers.length === 0 ? 380 : 468` (:111). A plain RN `ScrollView` list (:2, :138-166). The empty state is `flex-1` (:118). A `Menu overlay` (`absolute inset-0`, `components/ui/menu.tsx:126-138`) sits in the body (:169-194).
- `components/sessions/NewSessionSheet.tsx`: `height={300}` (:35). The project list is a plain `View` (:45-72) with no scroll at all.
- `components/sandbox/ConsoleSheet.tsx`: `height={360}` (:80). The pill strip is a plain RN `ScrollView horizontal` (:2, :85-113). The log pane is a `flex:1` view around a `BottomSheetFlatList` (:117-137). The ref type comes from RN `FlatList` (:5, :32).
- `components/sandbox/LaunchConfigSheet.tsx`: `height={352}` (:131). A `BottomSheetFlatList` sits inside a bordered `flex-1` container (:133-150).
- Fixed-height sheets whose content fits: `AttachmentSheet.tsx:64` (196), `RenameSessionSheet.tsx:29` (300), `RenameSheet.tsx:32` (300), `AddServerSheet.tsx:118` (392), `RepairSheet.tsx:79` (430), `app/gallery/daemon-menu.tsx:36` (468). `gallery/kit-content.tsx:163` uses the default.
- `components/chat/Composer.tsx` (295 lines, close to the 300-line cap):
  - `checkClipboardForImage` (:103-119) reads and attaches a PNG capped at `MAX_IMAGES`, with no dedupe.
  - `addClipboardListener` (:121-126) runs it on every image clipboard change.
  - `onAttach` (:266-269) opens `AttachmentSheet`, whose tiles are Photos/Camera/Files only (`AttachmentSheet.tsx:65-69`).
- Test infrastructure:
  - `vitest.config.ts:41-42` aliases `react-native` and `@gorhom/bottom-sheet` to the mocks.
  - `vitest.gorhom-mock.tsx:25-45` ignores every sizing prop and exports no `BottomSheetScrollView`.
  - `vitest.rn-mock.tsx:122` fixes `useWindowDimensions` at 390×844.
  - `DaemonSheet.test.tsx:40-45` and `NewSessionSheet.test.tsx:29-34` mock `ui/sheet` and render `children` only.
  - `components/ui/__tests__/text-imports.test.ts` already uses the source-scan pattern: `git ls-files` plus a regex, in a node environment.

## Established facts

@gorhom/bottom-sheet **5.2.14** (`node_modules/@gorhom/bottom-sheet/src`):

1. **Dynamic sizing is on by default, and the cap is `maxDynamicContentSize`.**
   - `components/bottomSheet/constants.ts:15`: `DEFAULT_DYNAMIC_SIZING = true`.
   - `hooks/useAnimatedDetents.ts:59-65`: with dynamic sizing off, only the provided snap points count.
   - :69-76: with it on, no detent exists until both `contentHeight` and `handleHeight` are measured.
   - :79-86: the detent is `containerHeight - min(contentHeight + handleHeight, maxDynamicContentSize ?? containerHeight)`, so the cap covers the handle plus the content.
   - :90-92: the dynamic detent is *appended* to any provided `snapPoints`. Dynamic mode must therefore pass no `snapPoints`, or a second detent appears.
   - `BottomSheetModal.tsx:546-551` spreads the remaining props into `BottomSheet`, so both props reach the detent hook.
2. **`BottomSheetView` measures itself and is unbounded.**
   - `components/bottomSheetView/BottomSheetView.tsx:44-57`: its `onLayout` writes `contentHeight` when dynamic sizing is on.
   - `styles.ts`: `position:'absolute', left:0, top:0, right:0`, with no height, so it reports its natural content height.
   - Yoga honours a child's flex basis only when the parent's main size is defined (`react-native/ReactCommon/yoga/yoga/algorithm/CalculateLayout.cpp:97`). A `flex-1` child inside a content-sized parent therefore takes its content height and does not collapse, so existing `flex-1` form bodies keep their height.
3. **Every gorhom scrollable writes the same `contentHeight`.**
   - `createBottomSheetScrollableComponent.tsx:101-107, :144`: `onContentSizeChange` calls `setContentSize`.
   - `useBottomSheetContentSizeSetter.ts:14-25`: that writes `animatedLayoutState.contentHeight` whenever dynamic sizing is on. No per-scrollable opt-out exists.
   - In a dynamic sheet whose `BottomSheetView` also contains a scrollable, two writers race: the view reports its full height and the list reports its content only. **Rule: a content-sized sheet has exactly one content writer.** Either it is all static (`BottomSheetView`) or its root is one `BottomSheetScrollView` that contains everything, header included.
4. **A scroll view as the sheet's root is bounded by the mask.**
   - `components/bottomSheet/BottomSheetContent.tsx:58-73, :182-213`: the content container gets an animated `height = sheetHeight - handleHeight` with `overflow:hidden`.
   - RN `ScrollView` base style is `flexGrow:1, flexShrink:1` (`react-native/Libraries/Components/ScrollView/ScrollView.js:1871-1876`), so a root scroll view fills and is clipped by that height. It scrolls once content exceeds the cap, while `onContentSizeChange` still reports the full content height.
   - `stickyHeaderIndices` is a stock RN `ScrollView` prop (`ScrollView.js:590-594`). `BottomSheetScrollView` wraps RN `ScrollView` via `Animated.createAnimatedComponent` (`BottomSheetScrollView.tsx:14-20`), which passes it through.
5. **A mounted sheet re-measures and animates when its content height changes.** This is what the drill-down host relies on.
   - Content writers fire on every layout or content-size change (facts 2 and 3), which recomputes the derived detents.
   - `BottomSheet.tsx:1586-1620` (`OnSnapPointsChange`): a changed `detents` array calls `evaluatePosition(SNAP_POINT_CHANGE)`.
   - `getEvaluatedPosition` returns `detents[currentIndex]` (:903). `evaluatePosition` then calls `animateToPosition(proposedPosition, …)` (:1063). It only snaps without animation when the *container* resized (:1055).
   - The content mask height also animates (`BottomSheetContent.tsx:208-212`).
   - Result: swapping the body of a still-mounted sheet animates to the new height. The modal must not remount, and the handle and background component types must stay stable across renders.
6. **Scrollable registration: the last one wins.**
   - `hooks/useScrollableSetter.ts:21-44`: each scrollable registers itself as the sheet's scrollable through `focusHook`, which defaults to `useEffect`.
   - `hooks/useScrollable.ts:87-99`: a new registration replaces the current one.
   - `bottomSheetScrollable/types.d.ts:39` exposes `focusHook`.
   - A second, horizontal `BottomSheetScrollView` in the console would take over the log list's scroll/pan coordination whenever it mounts after the list. Passing a no-op `focusHook` keeps it unregistered.
7. **Why a plain RN scroll container is gesture-starved.** `components/bottomSheetDraggableView/BottomSheetDraggableView.tsx:77-88` applies `activeOffset*`/`failOffset*` only when they are provided. The content pan gesture therefore activates in any direction. Gorhom scrollables run `Gesture.Native().simultaneousWithExternalGesture(draggableGesture)` (`createBottomSheetScrollableComponent.tsx:88-97`), and plain RN ones do not.

expo-clipboard **55.0.14**:

8. **API surface.**
   - `build/Clipboard.d.ts:112`: `hasImageAsync(): Promise<boolean>`.
   - :89: `getImageAsync({ format }): Promise<ClipboardImage | null>`. It returns null for "no image", and on iOS 16+ also for "paste denied", which are indistinguishable (:74-75).
   - `build/Clipboard.types.d.ts:13-27`: `ClipboardImage.data` already carries the `data:image/png;base64,` prefix.
   - :133: `addClipboardListener(listener): EventSubscription`.
   - :146-149: `isPasteButtonAvailable` / `ClipboardPasteButton` (iOS 16+ native control).
9. **Native behaviour (iOS).**
   - `ios/ClipboardModule.swift:62-63`: `hasImageAsync` returns `UIPasteboard.general.hasImages`. This is a content-type check, which iOS does not gate behind the paste prompt.
   - :66-69: `getImageAsync` reads `UIPasteboard.general.image`, which is the read that can raise "Allow Paste?".
   - :97-103: the listener observes `UIPasteboard.changedNotification`, which is delivered only while the app runs. That is why an image copied elsewhere while the app was backgrounded never attaches today.

## Decisions

- **One cap, owned by the primitive.** The cap is `maxDynamicContentSize = windowHeight - insets.top - 56`. On an 844pt iPhone that is 741pt, which matches today's 88% (743pt) for the overflow case, and it is not a percentage. No consumer passes a height or a cap. The old `height` prop is deleted, and typecheck flags every stale call site. A per-sheet cap can be added when a sheet actually needs one (YAGNI).
- **Content-sized sheets have one content writer (fact 3). The body shape picks the mode.**
  - *Static* (default): the body sits in `BottomSheetView` and is measured by `onLayout`. Used by Attachment, both Rename sheets, Add server, Repair, the gallery pages and the NewSession fallback.
  - *`scroll`*: the sheet's root is a `BottomSheetScrollView`, with `header` as sticky child 0 on an opaque sheet-coloured wrapper. Used by the composer host, DaemonSheet and NewSessionSheet. The header stays pinned exactly as today's title does. Bodies stop owning scroll views.
  - *`fixedHeight`* (opt-out): today's code path, with dynamic sizing off, one snap point and a `flex-1` body. It is allowed only for ConsoleSheet (360) and LaunchConfigSheet (352), which nest their own `BottomSheetFlatList` under non-scrolling chrome. In dynamic mode they would race (fact 3), and the console's terminal pane is a fixed viewport by design. The contract test pins this allowlist.
- **`overlay` slot.** DaemonSheet's absolute `Menu overlay` renders as a sibling after the scroll root. Placed inside the scroll content, it would scroll with the list.
- **`contentKey`.** In scroll mode the key sits on the scroll root, and ComposerSheets passes `view`. A drill-down then starts at offset 0 and the modal never remounts. A remount of the scrollable re-registers it (fact 6) and re-measures it (fact 5).
- **Stable handle and background.** They are hoisted to module-level components, so parent re-renders during a drill-down don't remount the handle (fact 5, last point).
- **ConsoleSheet pill strip.** It becomes `BottomSheetScrollView horizontal` with a no-op `focusHook` (facts 6 and 7). The list ref is typed as `BottomSheetFlatListMethods`, which drops the RN `FlatList` import.
- **"Visually unchanged" for sheets that already fit.** Content, spacing and chrome stay identical. The only permitted difference is that empty space below the last element disappears, because the sheet now sizes to its content. The brief's desired behaviour ("short content produces a short sheet") and the user's "each sheet sizes to its content" take precedence over keeping hand-picked slack. The rejected alternative was keeping those five sheets on `fixedHeight`: it keeps the hardcoded numbers the user asked to remove. The lane can overrule this.
- **Rejected: lowering the model sheet to a fixed pixel height** (brief). It re-creates clipping for a variable-length list.
- **Rejected: the header in `handleComponent`.** It measures correctly, but the handle's component identity changes on each drill, and the header's touchables would move into the handle's gesture detector.
- **Paste affordance.**
  - A fourth `AttachTile` ("Paste", lucide `ClipboardPaste`) renders only when `canPaste`.
  - `onAttach` awaits `hasImageAsync` (fact 9: no prompt) before presenting, so the tile row never reflows after opening.
  - Tapping calls `getImageAsync({format:'png'})`, a user-initiated read. The image is appended to `images` and capped at `MAX_IMAGES`. There is no dedupe, same as every source today.
  - A null result (no image, or paste denied) is a silent no-op.
  - `addClipboardListener` and its handler are deleted.
  - Rejected: `ClipboardPasteButton`. It is an iOS-16-only native control that cannot match the tile row's styling.
- **Test contract expression.** The mocks replace gorhom and RN with DOM stand-ins, so runtime sizing (`onLayout`, content-size events, detents) never runs in jsdom. The contract is therefore pinned at two levels:
  - **Props level** (`sheet.test.tsx`): the gorhom mock records `enableDynamicSizing`, `maxDynamicContentSize` and `snapPoints` as data attributes on the modal, plus a `BottomSheetScrollView` stand-in.
  - **Source level** (`sheet-contract.test.ts`): "no sheet body nests a plain RN scroll container" is a property of every sheet file, including future ones, which a per-fixture render test cannot cover.

## Group 1: sheet sizing/scrolling contract (kind: ui)

Commit: `fix(sheets): size sheets to their content with one cap and scroll overflow in the sheet`. Tasks 1–5, TDD in order.

**Task 1: mock and failing tests.**
- `vitest.gorhom-mock.tsx`: the `BottomSheetModal` mock renders `data-dynamic-sizing`, `data-max-dynamic-content-size` and `data-snap-points` from its props. Add a `BottomSheetScrollView` stand-in (`div`, `data-testid`, `data-horizontal`, `data-sticky` from `stickyHeaderIndices`). Keep the present/dismiss wedge behaviour intact.
- `components/ui/__tests__/sheet.test.tsx`, using `vi.mock('react-native-safe-area-context')` with top 47. New cases:
  - Default mode: dynamic sizing is on, the cap equals 844−47−56, and there are no snap points.
  - `scroll`: `header` and children render inside the scroll stand-in, header first and sticky. No `BottomSheetView` is used.
  - `overlay` renders outside the scroll element.
  - `fixedHeight`: dynamic sizing is off with a single snap point.
  - The existing four cases stay.
- New `components/ui/__tests__/sheet-contract.test.ts` (node environment, same pattern as `text-imports.test.ts`). Sheet files are tracked `app/**`/`components/**` `.tsx` files, excluding tests, that import from `ui/sheet`, `ui/sheet-row` or `@gorhom/bottom-sheet`. Assertions:
  - No value import of `ScrollView`/`FlatList`/`SectionList`/`VirtualizedList` from `react-native`.
  - No `<Sheet …>` element carries a `%`.
  - `fixedHeight` appears only in ConsoleSheet and LaunchConfigSheet.
  - `BottomSheetScrollView`/`BottomSheetFlatList` are imported only by `components/ui/sheet.tsx` and those two files.

**Task 2: primitive.** In `components/ui/sheet.tsx`:
- Props become `visible, onClose, children, testID, header?, scroll?, contentKey?, overlay?, fixedHeight?`, and `height` is removed.
- The cap comes from `useWindowDimensions` and `useSafeAreaInsets`.
- Pass no `snapPoints` in dynamic mode, and keep `index={0}`.
- The static body keeps `pb-[30px]` but drops `flex-1`. Scroll mode puts `paddingBottom: 30` in `contentContainerStyle`.
- Hoist the handle and background.
- Keep `Sheet` at 50 lines or fewer by extracting a small body renderer. Keep the dismiss-guard logic as is.

**Task 3: drill-down host.**
- `ComposerSheets.tsx`: delete `HEIGHTS`. Render `<Sheet scroll contentKey={view} header={…}>`. The header table holds the model title (close) and the features/perm titles (`SheetBackButton`), keeping the existing `${testID}-{view}-title`/`-back` test IDs.
- `ModelSheet.tsx`, `FeaturesSheet.tsx` and `PermissionSheet.tsx` render content only. Remove their `SheetTitle` and `BottomSheetScrollView`, and the model body's `flex:1`.
- New `components/chat/composer/__tests__/ComposerSheets.test.tsx`: drilling model → features → back → perm swaps the header and body while the mock modal's DOM node stays the same (no remount). Use a minimal config fixture, and mock lucide, nativewind, safe-area and `Switch`.

**Task 4: clipping sheets.**
- `DaemonSheet.tsx`: `<Sheet scroll header={title + subtitle} overlay={<Menu …/>}>`.
  - The list and add-card render as plain children, replacing the RN `ScrollView`.
  - The empty state drops `flex-1` and renders at its natural size.
  - The two-height hack is gone.
- `NewSessionSheet.tsx`: `<Sheet scroll header={<SheetTitle/>}>`, with the label and list as children.
- Update the `ui/sheet` mocks in `DaemonSheet.test.tsx` and `NewSessionSheet.test.tsx` to render `header` and `overlay`. The existing assertions stay unchanged.

**Task 5: remaining consumers.**
- `ConsoleSheet.tsx`: `fixedHeight={360}`, the gorhom horizontal strip with a no-op `focusHook`, and the ref typed as `BottomSheetFlatListMethods`.
- `LaunchConfigSheet.tsx`: `fixedHeight={352}`.
- Remove `height` from AttachmentSheet, RenameSessionSheet, RenameSheet, AddServerSheet, RepairSheet and `app/gallery/daemon-menu.tsx`.

**Verification (exit criteria of this group).**
- The new sheet and contract tests fail before tasks 2–5 and pass after. The whole vitest suite and `tsc --noEmit` pass.
- Device checks on the iOS simulator/device, all by the lane's QA:
  - The model picker with few models opens clearly shorter than today.
  - With many models it stops at the cap, and the list scrolls to the last model with the title pinned.
  - Model ↔ Features ↔ Permissions resizes with an animation, with no jump, flash or close, and each drill starts at the top.
  - The servers sheet with many servers scrolls to the last row, and dragging the handle closes it. The empty state renders at its natural size.
  - NewSession with many projects reaches and selects the last one.
  - The console strip with several running configs scrolls to the last pill, and the log list still scrolls and auto-follows.
  - Attachment, both Rename sheets, Add server (both steps) and Repair show identical content and spacing, the keyboard still lifts the form sheets, and Save stays reachable.

## Group 2: composer image paste (kind: ui)

Commit: `fix(composer): paste clipboard images from the attachment sheet instead of a background listener`. Tasks 6–8, TDD in order.

**Task 6: hook.** New `components/chat/composer/useClipboardImage.ts` returns `{ canPaste, refresh(), read() }`:
- `refresh` sets `canPaste` from `hasImageAsync` and never rejects.
- `read` calls `getImageAsync({format:'png'})` and maps the result to `SelectedImage`: `uri` = data URL, `base64` = prefix stripped, `mediaType: 'image/png'`, `name: paste-<ts>.png`. It returns null on null or throw.
- `SelectedImage` is a type-only import from `../Composer`.

Test `components/chat/composer/__tests__/useClipboardImage.test.ts` mocks `expo-clipboard`:
- No image (text only): `canPaste` is false and `getImageAsync` is never called.
- Image present: `read` returns the mapped image.
- `getImageAsync` returning null or throwing makes `read` return null.
- A source-scan case checks that no tracked file under `app/`, `components/`, `hooks/` or `lib/` calls `addClipboardListener`.

**Task 7: attachment tile.** `AttachmentSheet.tsx` gains `canPaste?: boolean` and `onPaste?: () => void`. A fourth `AttachTile` "Paste" (`attachment-sheet-paste`, `ClipboardPaste`) renders only when `canPaste`, and goes through the same `handle()` close path. New `components/chat/__tests__/AttachmentSheet.test.tsx`, which mocks `ui/sheet`, lucide and nativewind like its neighbours:
- The tile is absent when `canPaste` is false and present when it is true.
- Pressing it calls `onPaste` and then `onClose`.
- The three existing tiles are unchanged.

**Task 8: composer wiring.** In `Composer.tsx`:
- Delete the `expo-clipboard` import, `checkClipboardForImage` and the listener effect (:7, :103-126).
- Use `useClipboardImage`. `onAttach` awaits `refresh()` before `setSheetVisible(true)`.
- Pass `canPaste` and an `onPaste` that appends `read()`'s result through the existing `setImages(prev => [...prev, img].slice(0, MAX_IMAGES))`.
- The file shrinks. The text input is untouched.

**Verification (exit criteria of this group).**
- The hook and tile tests fail before tasks 7–8 and pass after. The whole vitest suite and `tsc --noEmit` pass.
- Device checks:
  - Copy an image in Photos/Safari, background Mainframe, return, and tap attach. Paste is offered, and tapping it attaches the image (at most one OS paste prompt, raised by that tap).
  - With text or nothing on the clipboard, there is no Paste tile.
  - Pasting text through the system menu in the composer inserts the text and attaches nothing.
  - Copying an image while the composer is open attaches nothing until Paste is tapped.

## Groups

| Group | Kind | Tasks | parallel_safe | depends_on |
|---|---|---|---|---|
| 1. Sheet sizing/scrolling contract | ui | 1–5 | false | none |
| 2. Composer image paste | ui | 6–8 | false | none |

Both groups edit `components/chat/AttachmentSheet.tsx`: group 1 removes one `height` prop and group 2 adds the tile. That shared file is why neither is parallel-safe. Neither depends on the other's behaviour, and either commit can land alone.
