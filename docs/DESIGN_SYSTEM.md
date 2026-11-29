# FreshHome — Design System (v2 "fresh green")

**Direction:** fresh, healthy and calm. Modern minimalism with the clarity of Apple Health and Things 3 and the confidence of Revolut, without copying any of them. One brand colour, generous whitespace, little nesting, no gradients in the interface (the app icon is the only exception), and no glassmorphism.

Source of truth: `apps/mobile/src/theme/tokens.ts`. Components read **semantic** tokens only, never raw hex values.

> The "UI/UX Pro Max" skill named in the brief is not installed in this environment. This system follows the brief's suggested palette, adjusted for accessibility as documented below.

## Colour

The brief's palette, with each adjustment it needed to pass **WCAG 2.2 AA** (ratios computed, not estimated):

| Token | Light | Dark | Use | Contrast check |
|---|---|---|---|---|
| background | `#F7F8F5` | `#101512` | Canvas | — |
| surface | `#FFFFFF` | `#19211C` | Cards, lists, bars | — |
| surfaceMuted | `#F0F2EE` | `#212B25` | Inputs, segmented track | — |
| hairline | `#E5E7EB` | `#2A352E` | Separators (decorative) | — |
| text | `#17211B` | `#E8EDE9` | Primary text | 15.5:1 / 15.6:1 |
| textSecondary | `#5B6472` | `#9AA6B2` | Supporting text | 5.6:1 / 6.6:1 (the brief's `#64748B` gave 4.46:1, which fails) |
| textTertiary | `#8B95A5` | `#6E7A86` | Placeholders and metadata only; never essential | 3.0:1 |
| **brand** | `#16A34A` | `#4ADE80` | Icons, active states, large marks | 3.3:1 (meets the 3:1 rule for UI components) |
| **accent** (button fill) | `#15803D` | `#4ADE80` | Primary actions | white on it 5.0:1 / `#0B1F12` on it 9.9:1 (white on `#16A34A` would be 3.3:1, which fails) |
| accentStrong | `#166534` | `#86EFAC` | Green text and links | 6.5:1 on accentSoft |
| accentSoft | `#DCFCE7` | `#173A24` | Tinted backgrounds, selected states | — |
| warning / soft | `#B45309` / `#FEF3C7` | `#FBBF24` / `#3A2E12` | Expiring, budget warnings | 4.5:1 / 9.9:1 (the brief's `#F59E0B` as text is 2.1:1, which fails) |
| danger / soft | `#B91C1C` / `#FEE2E2` | `#F87171` / `#3D1D1D` | Errors, destructive actions | 5.3:1 / 6.0:1 |
| info / soft | `#1D4ED8` / `#DBEAFE` | `#93C5FD` / `#1B2A44` | Neutral information | — |

Rules:
- **One brand colour.** Green marks what is actionable, selected or "good", never decoration.
- Status colours are reserved for state, and they always appear **with text or an icon**, never colour alone.
- Dark mode is a **selected palette** (its own steps), not an automatic inversion. It uses lifted surfaces and hairlines instead of shadows.
- Charts follow the dataviz rules: a single-series chart uses `accent` bars of at most 24px with 4px rounded tops, a recessive baseline, a hover/press tooltip and a **table view**.

## Typography

**Inter** (`@expo-google-fonts/inter`) has full Greek coverage and tabular figures. Each weight is its own family (`Inter_400Regular`, `500Medium`, `600SemiBold`, `700Bold`), so iOS, Android and the web resolve it without synthetic bolding. Text scales with system font size (`maxFontSizeMultiplier` 1.8 for content, 1.2 for tab labels).

| Variant | Size/Line | Weight | Use |
|---|---|---|---|
| title1 | 28/34 | Bold, −0.4 | Screen titles (deliberately modest) |
| title2 | 22/28 | Bold | Prices, key numbers |
| title3 | 19/24 | SemiBold | Section titles, empty states |
| headline | 16/22 | SemiBold | Card titles, buttons |
| body / callout | 16/23 · 15/21 | Regular | Content |
| subhead / subheadStrong | 14/20 | Regular / SemiBold | Lists, secondary content |
| footnote / caption | 13/18 · 12/16 | Regular / Medium | Metadata, labels |
| overline | 11/14 | SemiBold, +0.7 | Section labels; uppercase via `overlineCase()`, which drops the Greek tonos (ΚΥΡΙΑΚΗ, not ΚΥΡΙΑΚΉ) |
| numeric | 32/38 | Bold, tabular | Codes, hero numbers |

## Icons

**Lucide** (`lucide-react-native` + `react-native-svg`), drawn the same on every platform, behind one semantic API: `<Icon name="cart" />`. The stroke weight follows the state (1.75 regular → 2.25 for active). No emoji as interface icons.

## Space, shape, elevation

- 4-pt grid (`xxs 2 · xs 4 · sm 8 · md 12 · lg 16 · xl 24 · xxl 32 · xxxl 48`).
- Radius: `sm 10` (icon wells), `md 14` (inputs, buttons), `lg 18` (cards), `xl 24`, `pill`.
- Elevation 1 is a barely-there double shadow; elevation 2 is for floating elements. There are no shadows in dark mode.
- Touch targets: at least 44pt; standard rows and buttons are 52pt; supermarket mode will use 64pt.

## Navigation

| Phones and tablets (< 900px) | Wide screens (≥ 900px) |
|---|---|
| Bottom bar: **Αρχική · Λίστες · Διατροφή · Οικονομικά · Περισσότερα**, with labels always visible and a soft pill behind the active icon | Left sidebar (248px) with brand, the same five destinations and the signed-in account. Content is a centred column, never a stretched phone layout |

- **Περισσότερα** gathers notifications, the family, tools (pantry, meal plan, recipes and scanning are marked "Σύντομα" and are not tappable until built), preferences, the account and, for admins, the admin dashboard.
- The **admin** area has its own sidebar (desktop) or chip row (phone).
- **Quick-add:** the prominent "add product" button is designed into the Lists experience and ships with the shopping-list feature. It isn't shown before it works.

## Components (`src/components/ui`, `src/components/admin`)

`AppText`, `Button` (primary/secondary/ghost/destructive), `Card` (surface/accent/warning/danger/muted), `TextField`, `ListGroup` + `ListRow` (the title keeps at least 45% of the width, the value truncates at 50%), `Segmented`, `EmptyState`, `Skeleton` (static under Reduce Motion), `Avatar`, `InlineAlert`, `Icon`, `TabBar` (bottom bar or sidebar), plus admin kit pieces: `StatTile`, `Badge`, `Chip`, `Section`, `Pager`, `BarChart`, `KV`.

## Interaction and accessibility

- Haptics on native: tap, select, success and error. Web relies on visible press states and hover states on the sidebar.
- Dialogs use `lib/dialogs.ts`: native alerts on iOS/Android and the browser's accessible `confirm`/`alert` on the web.
- Every interactive element has a role and label; tabs use `tablist`/`tab`; progress bars expose `accessibilityValue`; errors are announced through live regions.
- Safe areas are respected everywhere (`viewport-fit=cover` on the web).

## Copy (Greek first)

- Polite plural, short sentences, one idea each.
- Dates are DD/MM/YYYY; money is `Intl.NumberFormat('el-GR', EUR)`, e.g. 4,99 €.
- No food-safety or medical claims; anything estimated is labelled as an estimate.
