# Recall Studio — Design system

Tokens live in `apps/web/app/globals.css` (`:root` for light, `.dark` for dark) and are exposed to Tailwind through `@theme inline`.

## Color
| Role | Light | Dark |
|---|---|---|
| ground `--bg` | #f7f8f7 | #121716 |
| elevated `--bg-elevated` | #ffffff | #1a2120 |
| ink `--ink` | #16201e | #e8ecea |
| accent (actions, selection, data) `--accent` | #0f766e petrol teal | #35b5a9 |
| ok / bad / warn | #1f7a3a / #b3261e / #9a6400 | #5fcf85 / #ff8a80 / #f2b84b |
| Again / Hard / Good / Easy | red / amber / teal / green | same hues, lighter |

Rules: color goes on data and state, not chrome. Correct/incorrect are always paired with an icon and a text label. One accent; no gradients, no glass (except the opt-in glass mode below).

## Type
UI family: **Pretendard Variable** (self-hosted via npm, Korean + Latin), system sans fallback. Question text (`.prose-q`, `--font-prose`) sets Latin in **Times New Roman** via the `Recall Serif` local() alias at `size-adjust: 110%` (Times/Tinos/Liberation Serif fallbacks); Hangul falls through to Pretendard. Mono = system mono for JSON/code only. Scale: 12 / 13 / 14 / 15 / 17–19 (question prompt) / 20 (page title) / 24 (stat). Body line-height 1.55; question prose 1.7; measure ≤ 840px.

## Layout
- Shell: fixed 240px sidebar with its own viewport-height scroll area (hidden in Study/Exam focus mode), 56px top bar with global actions (Copy LLM prompt, shortcuts, theme). Deck/subject disclosure menus show up to five recently reviewed active items and a link to the full list; mobile uses the same menus in the drawer.
- Study: single column, max 840px, progress strip on top, prompt → answer area → verdict → explanation → rating bar → notes.
- Import: validation + import is the first primary action above the input in both tabs. At desktop widths (≥1024px), deck, subject and overwrite settings sit to the right of the input; smaller screens stack them. Detailed help starts collapsed.
- Mobile (<768px): study and exam actions stay at the visible viewport's bottom, with safe-area padding and space reserved below the content. Keyboard resize/scroll events reposition the bar; touch devices open answer keyboards only on deliberate focus. Form controls use at least 16px text to prevent focus zoom. Multi-import rows become stacked file cards, and wide question tables scroll within their own container.
- Breakpoints checked: 1440 / 1280 / 768 / 390.

## Components
Buttons (primary / secondary / ghost / soft / danger), inputs, badges, dialog (Radix), checkbox/switch (Radix), tooltip/dropdown (Radix), panel, empty/error/skeleton states, progress strip, rating bar (signature element: four FSRS grades with next intervals), notes panel (one per review round), heatmap + bar charts (plain SVG, one hue).

## Motion
150–250ms state transitions only; `rs-pop` scale-in for dialogs/result; reduced-motion respected.

Async feedback: requests and navigation share a non-blocking top progress bar and status after 300ms; waits over 6 seconds explain that the server is still responding. Passive inbox polling stays quiet. Pending action buttons immediately show a spinner, busy state and progress strip and prevent repeated clicks. Initial data loads use labelled loading panels; cached data stays visible during refresh. Unknown durations remain indeterminate; multi-file imports show actual completed/total files for each validation/save phase. Progress/spinner animations respect reduced motion, and status messages use polite announcements.

## Keyboard
Documented in-app (`?`). Scope manager: global < page < study < modal (exclusive). Never fires inside inputs/textareas/contenteditable or during IME composition; Every textarea (shared `Textarea`, `lib/enter-submit.ts`): Enter submits (⌘/Ctrl+Enter too), Shift+Enter is a newline, never mid-IME.

## Glass mode (opt-in, iOS 26/27 Liquid Glass)
Settings → 화면 → 글래스 모드. Per browser (localStorage `rs-glass`, applied before first paint by `GLASS_BOOT_SCRIPT`), never sent to the API; off = the design above, untouched. Purely visual: rules live in `app/glass.css`, all scoped to `html[data-glass]`; components only carry markers (`data-lg`, `data-variant`, `data-lg-bar`, `data-lg-overlay`, `data-lg-icon`).
- Follows Apple's HIG: Liquid Glass only on the functional layer (top bar controls, sidebar, menus/popovers/tooltips, alerts, toasts, floating study toolbar, prominent buttons); the content layer (cards/panels) uses standard frosted materials; regular variant (more frost) behind text, clear variant for bars and buttons; no glass on glass.
- iOS 27: one clear ↔ opaque slider (`--lg-t` 0–1, Apple's default is the middle), darker contour edge, brighter specular, uniform toolbar once content scrolls under the top bar.
- iOS look: SF Pro / Apple SD Gothic Neo, grouped-background palette and fills, large titles, capsule buttons, 51×31 switches whose knob turns to glass while pressed, capsule slider knob, segmented tabs, round checkmarks, concentric radii.
- Optics (`components/glass/`): edge lensing with chromatic dispersion = per-size SVG displacement filters in `backdrop-filter` (Chromium; others keep the frost; math in `lib/glass-refraction.ts`); a specular rim from inset shadows aimed by `--lg-angle` (pointer / device tilt); a WebGL mesh-gradient wallpaper with drifting orbs (half resolution, paused when hidden, still frame when motion is off).
- Accessibility: Reduce Transparency → near-opaque, no lensing; Increase Contrast → stronger fills and edges; Reduce Motion / 움직임 효과 off → still wallpaper, fixed light, no springs.

