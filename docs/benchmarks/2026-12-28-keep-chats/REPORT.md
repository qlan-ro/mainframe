# Keeping the last two chats ready, 28 December 2026

**Question.** The [27 December experiment](../2026-12-27-design-build/keep-chats-experiment.patch) kept two chats mounted and hidden. How much of its gain is left once scroll place, focus, drafts and shortcuts behave as before, and what does it cost?

**Answer.** Switching back to a long chat is 39 ms faster with the mouse and 22 ms faster with the keyboard in the message box. Switching away is 8 ms and 34 ms slower. Two hidden long chats cost about 27 MB.

**Verdict: not merged.** There and back saves about 31 ms with the mouse and costs about 11 ms with the keyboard. That is too little for a second and third live chat in the page, which every focus, shortcut and test lookup then has to skip. The code is in [`keep-chats.patch`](keep-chats.patch), against `394afe26f`, and in #1389, closed.

## Results

WKWebView, production UI, median milliseconds to the visible chat plus two frames. `main` is `394afe26f`, `after` is the patch on top of it. Differences carry a bootstrap 95% interval.

| Case | main | after | Difference | Trials each |
|---|---:|---:|---:|---:|
| Back, mouse | 140 | 101 | **-39 [-52, -26]** | 21 |
| Back, mouse, every loaded row drawn | 147 | 113 | -34 [-47, -21] | 21 |
| Away, mouse | 62 | 70 | +8 [+3, +12] | 21 |
| Back, keyboard | 128 | 106 | **-22 [-30, -11]** | 24 |
| Back, keyboard, every loaded row drawn | 135 | 114 | -22 [-28, -6] | 24 |
| Away, keyboard | 49 | 82 | +34 [+19, +38] | 24 |
| Reload | 456 | 454 | -2 [-54, +88] | 9 and 10 |
| One older page | 194 | 205 | +11 [-33, +49] | 9 |

"Mouse" takes focus off the message box 80 ms before the click, as a press on a sidebar row does in WebKit. An earlier mouse run, on a build with the same view code, read away as +26 [+11, +35], so treat the +8 as the low end.

Memory of the web process, median of 3 sessions each:

| State | main | after |
|---|---:|---:|
| One long chat open | 260 MB | 269 MB |
| Small chat open, one long chat visited | 239 MB | 248 MB |
| Small chat open, two long chats visited | 253 MB | 280 MB |

## Setup

A made-up fixture from [`ui/gen.py`](../harness/README.md): two long chats and an empty one. Both arms used the same release daemon, ran in the same session and rotated their order. Rounds were not gated on load, which was between 3.7 and 7.2.

## What was tried

| Variant | Back | Away | Why not |
|---|---:|---:|---|
| Hidden chat taken out of the document | -8 to -18 | +11 to +22 | WebKit lays the whole chat out again when it returns, about 31 ms |
| `visibility: hidden` and `inert` on the hidden chat | -4 | +49 | Both restyle every row. `content-visibility: hidden` on the frame does not |
| The message box kept too, never focused again | -38 to -58 | +17 to +30 | Typing after a switch went nowhere |
| Message box always focused on return | -8 to -19 | +37 to +49 | Moving focus costs WebKit about 30 ms with this much in the page. Focus now moves only if the message box had it |

React's `Activity`, which stops a hidden chat's effects, costs nothing measurable. React work is 19 to 20 ms of a switch; the rest is WebKit style and layout.

## Not measured

- The first script's size, Windows' WebView2, and real histories.
- CPU while a hidden chat answers. A test in the patch shows that it renders nothing.
