# Katana Sushi — Bold Design Direction

**Status:** Proposed for approval
**Replaces:** `DESIGN_DIRECTION.md` as the visual direction for future redesign work
**Scope:** Customer application and staff interface
**Hard constraints:** Preserve behavior, business logic, API calls and payloads, validation, routes, tested accessible names (or update tests), and the POS functional structure. Do not alter any receipt, bill, order-slip, kitchen-slip, or other print output.

## 1. The creative brief

### Concept: The Counter and the Cutting Board

Build one unmistakable Katana Sushi world with two expressions:

- **Customer app — The Counter:** an editorial restaurant journal that moves from appetite to action. Full-bleed food photography, confident headlines, warm paper, lacquer-red wayfinding, and spacious layouts make the experience feel crafted rather than like a generic ordering portal.
- **Staff app — The Cutting Board:** a precise, calm operations instrument. Ink-dark navigation, warm high-contrast work surfaces, strong data hierarchy, compact controls, and clear state color make busy service legible at a glance.

**Mood words:** exacting, tactile, generous, vivid, composed, contemporary, unmistakably Japanese-inspired without relying on clichés.

**Recognition cues**

1. A single deep lacquer red (`#8C1D2C`) used as a decisive signal—not as a blanket background.
2. Warm washi canvas with a barely visible fine-grain texture, balanced by ink-black typography.
3. An editorial display face, oversized numerals, and small uppercase section labels with deliberate tracking.
4. A single seigaiha wave drawn as a fine-line signature: cropped into the home hero, a customer confirmation, and the staff rail brand band. Never tile it behind ordinary cards.
5. Food images treated like editorial photography: edge-to-edge crops, consistent aspect ratios, deep natural shadows, and no floating clip-art or generic food emoji.
6. A signature **Sashimi Slice** interaction: the active route/category indicator glides as one lacquer-red line; it never bounces, flashes, or changes shape arbitrarily.

The customer and staff apps share color roles, typography, spacing, radii, states, and motion. They do **not** share the same density: the customer experience breathes; the staff console is compact and information-forward.

## 2. Visual system

### 2.1 Color roles

| Role | Value | Use |
|---|---|---|
| Lacquer | `#8C1D2C` | Primary action, selected state, active indicator, key price emphasis |
| Lacquer deep | `#64121F` | Pressed/hovered primary; dark brand band |
| Lacquer wash | `#F5E8E8` | Selected row, selected chip, soft alert background |
| Washi | `#F4EFE7` | Main customer canvas and selected staff sections |
| Porcelain | `#FFFCF6` | Customer cards, drawers, forms, dialogs |
| Paper white | `#FFFFFF` | Staff working surface, table rows, high-clarity inputs |
| Ink | `#1D1A17` | Primary text and dense staff navigation |
| Secondary ink | `#625B54` | Secondary labels and supporting copy |
| Hairline | `#D8CFC2` | Rules, field borders, quiet separators |
| Deep hairline | `#B6AA9B` | Strong dividers and component boundaries |
| Success | `#17643A` | Completed/available state and confirmation |
| Success wash | `#E9F3EC` | Success surface |
| Warning | `#714200` | Attention text and warning icons |
| Warning wash | `#FFF2D8` | Warning surface |
| Danger | `#8C1D2C` | Error/destructive text and actions |
| Danger wash | `#F5E8E8` | Error surface |
| Information | `#17566E` | Informational text and actions |
| Information wash | `#E7F1F6` | Information surface |
| Decorative copper | `#A45B32` | Non-text rules, photo annotations, tiny brand details only |

**Contrast verification (WCAG relative-luminance calculation):**

| Foreground / background | Contrast | Result |
|---|---:|---|
| Ink `#1D1A17` / Washi `#F4EFE7` | 15.13:1 | AAA |
| Secondary ink `#625B54` / Washi `#F4EFE7` | 5.84:1 | AA |
| Lacquer `#8C1D2C` / Washi `#F4EFE7` | 7.88:1 | AAA |
| White `#FFFFFF` / Lacquer `#8C1D2C` | 9.02:1 | AAA |
| Success `#17643A` / Washi `#F4EFE7` | 6.28:1 | AA |
| Warning `#714200` / Washi `#F4EFE7` | 7.39:1 | AAA |
| Information `#17566E` / Washi `#F4EFE7` | 7.08:1 | AAA |

These are text contrast pairs. Decorative copper is not text or the sole carrier of meaning. Verify any alternate combination before implementation; do not assume a wash color has enough contrast for text. Error, success, and warning always include an icon or written label, not color alone.

### 2.2 Typography

Use the existing approved font families to avoid a new font package or extra font request:

- **Display:** Syne, for editorial headlines, page titles, large totals, and hero numerals.
- **Text/UI:** Zen Kaku Gothic New, for body copy, form controls, labels, menu descriptions, and staff data.
- **Fallback:** system sans-serif; Japanese glyphs must fall back cleanly.
- **Numbers:** tabular numerals for prices, counts, dates, and table data. Keep prices aligned and never animate a value by changing its width.

| Token | Size / line-height | Weight | Tracking | Use |
|---|---|---:|---:|---|
| Hero display | 64/0.98 desktop; 42/1.02 phone | 700 | -0.045em | Customer home editorial statement |
| Display | 48/1.02 desktop; 36/1.05 phone | 700 | -0.04em | Major customer hero/title |
| Page title | 34/1.1 | 700 | -0.03em | Customer page and staff page title |
| Section title | 24/1.2 | 700 | -0.02em | Editorial section, staff panel |
| Card title | 18/1.3 | 600 | -0.01em | Product, reservation, metric card |
| Body large | 17/1.55 | 400 | 0 | Customer descriptions and guidance |
| Body | 15/1.45 | 400 | 0 | Default customer/staff copy |
| UI compact | 13/1.35 | 500 | 0 | Table detail and staff control |
| Eyebrow | 11/1.2 | 700 | 0.12em | Overlines, category, field group |
| Data | 14/1.3 | 600 | 0; tabular | Prices, quantities, timestamps |

Never use 9–10 px text for meaningful information. Headlines are not all-caps by default. Eyebrows and short status labels may use uppercase.

### 2.3 Layout, spacing, and sizing

Use a 4 px base scale: `4, 8, 12, 16, 24, 32, 48, 64, 80, 96`.

- Customer page gutters: 24 px phone, 40 px tablet, 64 px desktop; cap editorial content at 1280 px.
- Customer section rhythm: 64–96 px desktop, 48–64 px phone.
- Customer image cards: generous image area; metadata has 20–24 px inset.
- Staff canvas: 24 px desktop, 16 px tablet; panel gaps 16 px; dense data row 48–56 px.
- Touch actions: at least 44 × 44 px. Dense desktop-only controls may be smaller only when the hit target remains accessible.
- Keep current responsive breakpoints available; art direction may change at 390, 768, 1024, 1280, and 1536 px.

### 2.4 Shape, depth, and texture

| Token | Value | Use |
|---|---:|---|
| `r-control` | 10 px | Inputs, compact buttons, select |
| `r-card` | 18 px | Customer product and feature cards |
| `r-panel` | 14 px | Staff cards, tables, dialogs |
| `r-sheet` | 26 px | Customer mobile bottom sheets |
| `r-pill` | 999 px | Compact chips and status markers only |

Elevation is layered, never glowy:

- Hairline: `0 1px 0 rgba(29,26,23,.06)`
- Card: `0 8px 24px rgba(29,26,23,.07)`
- Floating: `0 16px 48px rgba(29,26,23,.14)`
- Modal: `0 28px 80px rgba(18,16,15,.24)`

Texture is limited to a fine washi grain at near-invisible opacity and the thin wave line. Use CSS or a small inline SVG; do not add a large background image, a new asset dependency, or a texture that lowers text contrast. Photo overlays must be local to image regions.

### 2.5 Shared component language

- **Buttons:** primary lacquer, ink secondary, quiet text/outline; clear hover, pressed, disabled, busy, and focus states. One hierarchy everywhere.
- **Inputs:** visible label, strong focus outline, inline error message and icon, no placeholder-only forms.
- **Tabs/chips:** one sliding Sashimi Slice indicator; horizontal scroll on narrow widths, keyboard support retained.
- **Cards:** real content hierarchy and image treatment; customer cards spacious, staff cards dense. Same border, color, radius, state language.
- **Dialogs/drawers:** one backdrop and one entrance/exit pattern; customer mobile workflows may use a bottom sheet, staff detail/edit uses a side drawer where space permits.
- **States:** shared skeleton, empty, error, success, and toast compositions. Reserve semantic colors for state, not decoration.
- **Icons:** Lucide outline at a consistent 1.8 px stroke; icon-only controls retain accessible names and at least 44 px target.

## 3. Customer app — annotated wireframes by audited route

The customer app is a continuous editorial-to-task journey. Its persistent navigation is a refined top bar on desktop and a bottom bar on phone. The active item receives the same sliding lacquer line, with text labels always present. Keep all existing routes and tested accessible names.

### `/` — Home and footer

```text
┌───────────────────────────────────────────────┐
│ slim brand nav / location / order action      │
├───────────────────────────────────────────────┤
│ FULL-BLEED SUSHI PHOTO       wave line         │
│ KATANA / large Syne editorial headline        │
│ one-line invitation        [Explore menu →]    │
├───────────────────────────────────────────────┤
│ three editorial entry tiles: menu / reserve / │
│ takeout; one image, one clear action each      │
├───────────────────────────────────────────────┤
│ signature dishes: horizontal image-led strip  │
│ location / hours / contact / restrained wave  │
└───────────────────────────────────────────────┘
```

Hero uses a single compelling, properly cropped food/chef image with a dark local gradient behind text; the headline and CTA replace the small generic landing-page feel. Location and footer remain findable.

**What you will see**
- A cinematic food photograph filling the first viewport, with a large editorial headline—not a small title over a familiar card layout.
- Menu, reservation, and takeout as three distinct image-led choices with clear actions.
- A thin wave signature and location details anchoring the long page without wallpapering it.

### `/menu` — Customer menu

```text
┌───────────────────────────────────────────────┐
│ nav / search                                   │
├───────────────────────────────────────────────┤
│ MENU / short intro / compact search control   │
├ sticky: scroll-spy category chips + red rule ─┤
│ wide featured dish image + editorial callout  │
│ two-column image cards (one on narrow phones) │
│ image / category / name / short description   │
│ price / favorite / [Add]                       │
├───────────────────────────────────────────────┤
│ persistent compact cart cue / bottom nav     │
└───────────────────────────────────────────────┘
```

Category chips remain sticky and track the visible section. Product images use stable aspect ratios and lazy loading. Selecting a product opens its details as a sheet that shares the product image and name where supported; fallback is the same quick fade/slide. Existing search, favorites, category, and add behavior stay intact.

**What you will see**
- A clear featured dish followed by confident, photo-forward product cards.
- A sticky category strip whose single lacquer indicator glides as the menu scrolls.
- Item detail presented as a polished image-led sheet, with the add action remaining obvious and accessible.

### `/takeout` — Pickup ordering

```text
┌───────────────────────────────────────────────┐
│ pickup / step cue / existing order context    │
├───────────────────────────┬───────────────────┤
│ menu / category / product │ compact cart      │
│ image cards and add       │ items + stepper   │
│                           │ schedule + fields │
│                           │ total / continue  │
└───────────────────────────┴───────────────────┘
 phone: menu first; cart opens as anchored sheet
```

Keep the existing products, pickup schedule, customer fields, validation, and cart flow. On phone the cart becomes a bottom sheet; quantity stepper and total remain visible in the checkout progression.

**What you will see**
- A task-oriented pickup header and explicit progress, instead of disconnected blocks.
- Products and the compact cart clearly separated on wide screens; an intentional cart sheet on phone.
- A refined quantity stepper, pickup-time selection, and strong total/continue hierarchy without changing any fields or rules.

### `/reserve` — Reservation hub

```text
┌───────────────────────────────────────────────┐
│ warm editorial hero / “Make it a moment”      │
├───────────────────────┬───────────────────────┤
│ BOOK A TABLE          │ FIND A RESERVATION    │
│ photo / details / CTA │ quiet art / lookup CTA│
├───────────────────────────────────────────────┤
│ location and booking reassurance              │
└───────────────────────────────────────────────┘
```

Two clear choices occupy the first view. Use a split editorial composition on desktop and stacked, full-width actions on phone.

**What you will see**
- A distinctly branded reservation landing hero, not a row of same-weight buttons.
- Booking and status lookup made into two contrasting, easy-to-scan choices.
- The same image, typography, card, and action language as Home and Menu.

### `/reserve/book` — Table reservation form

```text
┌───────────────────────────────────────────────┐
│ BOOK A TABLE / step 1 of N / progress line    │
├───────────────────────┬───────────────────────┤
│ date + time           │ guest count / details │
│ existing fields       │ existing fields       │
│ inline validation     │ inline validation     │
├───────────────────────────────────────────────┤
│ sticky mobile summary / [Continue or submit]  │
└───────────────────────────────────────────────┘
```

Use the existing fields, order, validation, and API calls. Group the form into clear visual steps only where the current flow allows; no new gates or changed required fields.

**What you will see**
- A clear title and persistent step/progress cue that gives the form a beginning and end.
- Spacious, labeled fields with errors placed beside the field they describe.
- A thumb-reachable mobile action bar that does not obscure input or validation.

### `/reservation/status` — Reservation lookup/status

```text
┌───────────────────────────────────────────────┐
│ back / RESERVATION STATUS                     │
├───────────────────────────────────────────────┤
│ reference search card / [Find reservation]   │
├───────────────────────────────────────────────┤
│ result: date, time, guests / status chip      │
│ clear progress rail / retry or next action    │
└───────────────────────────────────────────────┘
```

Loading, no result, error, and confirmed states use the shared status/empty system. Preserve reference lookup and meaning; eliminate bespoke ripple exits in favor of shared route motion.

**What you will see**
- A calm, focused lookup screen instead of split visual identities.
- Status expressed by a readable label, icon, and progress—not color alone.
- A consistent back transition and a purpose-built result card.

### `/catering` — Catering introduction

```text
┌───────────────────────────────────────────────┐
│ generous event-table photograph               │
│ CATERING / editorial headline / [Plan an event]│
├───────────────────────────────────────────────┤
│ package/event imagery in an editorial strip   │
│ inquiry alternative / concise next step       │
└───────────────────────────────────────────────┘
```

Preserve package and event content; make the page feel like a crafted event offering rather than another generic customer form.

**What you will see**
- A large food/event image with editorial type and a confident booking action.
- Package imagery in a consistent visual sequence, not unrelated cards.
- A clear alternate inquiry path with matching visual hierarchy.

### `/catering/book` — Catering booking

```text
┌───────────────────────────────────────────────┐
│ CATERING REQUEST / progress                   │
├───────────────────────────┬───────────────────┤
│ package + event details   │ sticky summary    │
│ venue + contact fields    │ selected package  │
│ existing validation       │ next action       │
└───────────────────────────┴───────────────────┘
 phone: one column; summary folds into sheet
```

Keep all current sections and fields. The summary reflects existing selections and never introduces a new business rule.

**What you will see**
- A guided form with editorial section headings and consistent field rhythm.
- A useful desktop summary and a compact mobile summary sheet.
- Validation and submission states that feel like the same family as reservation and pickup.

### `/catering/inquiry` — Catering inquiry

```text
┌───────────────────────────────────────────────┐
│ CATERING INQUIRY / short reassurance          │
├───────────────────────────────────────────────┤
│ existing inquiry fields, visibly labeled     │
│ inline errors / [Send inquiry]                │
│ success replaces form content in same frame  │
└───────────────────────────────────────────────┘
```

Use the existing inquiry schema and success behavior. Keep the form intentionally shorter and more focused than the booking route.

**What you will see**
- A quiet, single-purpose form rather than a booking-page clone.
- Errors and helper text aligned to their inputs, with a clear submit state.
- An elegant in-place success confirmation that does not reset or hide important information unexpectedly.

### `/feedback` — Customer feedback

```text
┌───────────────────────────────────────────────┐
│ THANK YOU FOR VISITING / rating prompt        │
├───────────────────────────────────────────────┤
│ accessible rating choices                     │
│ existing comment and feedback fields          │
│ [Send feedback]                               │
└───────────────────────────────────────────────┘
```

Retain the same accessible names and rating behavior. Use a large, keyboard-operable rating treatment and compact form.

**What you will see**
- A warm invitation that prioritizes the rating and makes the choices easy to tap.
- The existing text fields styled as part of the same form system.
- A clear submission/success state with restrained motion.

## 4. Staff interface — annotated wireframes by audited page/view

### Staff shell — all `/staff/*` pages

```text
┌──────────────┬────────────────────────────────┐
│ 64 px rail   │ top bar: page / location / user│
│ Katana mark  ├────────────────────────────────┤
│ active red   │ title + contextual actions     │
│ slice        │ compact work canvas            │
│ icon + label │ cards / tables / detail panels │
└──────────────┴────────────────────────────────┘
```

At 1024 px the rail expands to icon + label; at 768 px it becomes a compact navigation rail with labels available through persistent tooltips/accessible names, never icon-only without an accessible name. The content canvas stays light and high contrast. Do not alter route structure.

### `/staff/login` — Login

```text
┌──────────────────────────────┐
│ dark ink field / wave line   │
│ KATANA / STAFF               │
│ elevated porcelain login    │
│ existing auth fields        │
│ [Sign in] / error feedback  │
└──────────────────────────────┘
```

**What you will see**
- A composed ink-and-washi login scene with one cropped wave detail.
- One confident form card, strong labels, and clear authentication feedback.
- Ambient typing/long loops replaced by brief, intentional interaction feedback.

### `/staff/dashboard` — Role-aware dashboard

```text
┌ rail ┬ top bar / TODAY / date / actions       ┐
│     ├────────────────────────────────────────┤
│     │ KPI  KPI  KPI  KPI (animated numerals) │
│     ├──────────────────────┬─────────────────┤
│     │ plain-SVG trend       │ service status  │
│     │ sparkline + legend    │ action chips    │
│     ├──────────────────────┴─────────────────┤
│     │ activity timeline / alerts / quick links│
└─────┴────────────────────────────────────────┘
```

Role-based data and actions remain exactly those already available. Sparklines are lightweight inline SVG, with text values available to assistive technology; no chart dependency.

**What you will see**
- A strong top row of role-relevant KPIs with tabular values and small SVG trend lines.
- A clear status/alert lane that separates urgent work from reference data.
- A chronological activity timeline and quick actions in a restrained density.

### `/staff/inventory` — Inventory

```text
┌ rail ┬ INVENTORY / search / actions           ┐
│     ├ tabs: Stock | Reservations | Movements  │
│     ├ stock level summary + alert chips       │
│     ├ materials table: name / on hand / unit  │
│     │ bar / threshold / row actions           │
│     └ stock in / waste / yield tools          │
└─────┴────────────────────────────────────────┘
```

Subsections **Materials, Stock In, Waste disposal, Menu products, Yield estimator, Conversion rules** use the same title, tab, input, table/card, and alert grammar. Searchable material selection keeps keyboard behavior and exposes material/unit/stock context. At tablet widths dense rows become labeled cards without removing data.

**What you will see**
- A single inventory command center with clearer stock/threshold bars and semantic alert chips.
- Search and stock actions positioned in a predictable tool row.
- Materials and movements that adapt to tablet widths without tiny text or clipped columns.

### `/staff/inventory/read-only` — Read-only inventory

```text
┌ rail ┬ INVENTORY / READ ONLY chip             ┐
│     ├ same inventory hierarchy and stock bars│
│     └ no edit/stock-in/waste action controls │
└─────┴────────────────────────────────────────┘
```

**What you will see**
- The same inventory visual language, so the route is immediately recognizable.
- A persistent “Read only” label and no misleading enabled editing controls.
- Clear stock levels and alerts with the same responsive rows.

### `/staff/pos` — POS (all order paths and existing-table modes)

The POS layout and functional structure are protected. Keep order-path tabs scrolling away, the pinned menu header, compact cart, table board, drag/drop, and session popup. The redesign changes visual hierarchy, surfaces, and states only.

```text
┌ rail ┬ POS top bar / order context             ┐
│     ├ order-path tabs (scroll away as today)   │
│     ├ pinned category/search menu header      │
│     ├ product grid              ┬ compact cart│
│     │ image / name / price      │ items/total │
│     │ add feedback              │ checkout    │
│     └ table board and existing mode remain    │
│       available through current interactions  │
└─────┴────────────────────────────────────────┘
```

On tablet, improve contrast between the product workspace and cart without changing their behavior. Existing table, Unlimited session, rounds, bill preview, payment, pickup, and walk-in flows retain their current controls and order logic. Table tiles gain a number-first hierarchy, readable state label, and visible drag affordance. Existing popups use the unified dialog/sheet skin. Do not alter print previews/templates or any printed output.

**What you will see**
- A more legible service console with clear product imagery, category hierarchy, and an unmistakably compact cart.
- Table tiles where table number and availability are findable in one glance; drag affordances remain visible.
- Add-to-cart, checkout, rounds, and session feedback that feels polished without rearranging the POS order path.

### `/staff/pos/history` — POS history

```text
┌ rail ┬ TRANSACTIONS / date + search + filters  ┐
│     ├ totals strip / status chips              │
│     ├ readable table: time / reference / total│
│     └ tablet: labeled transaction cards       │
└─────┴────────────────────────────────────────┘
```

**What you will see**
- Filters grouped in one compact, high-contrast toolbar.
- Transaction totals and statuses made scannable with tabular numbers and semantic chips.
- Phone/tablet records presented as labeled cards rather than squeezed columns.

### `/staff/pos/unlimited-settings` — Unlimited settings

```text
┌ rail ┬ UNLIMITED DINING / explanation         ┐
│     ├ settings grouped by task                │
│     ├ current state / warning or confirmation │
│     └ [Save]                                  │
└─────┴────────────────────────────────────────┘
```

**What you will see**
- A focused settings page with the current state visible before controls.
- Clear warning and saved states using the global status language.
- Touch-sized controls and a stable primary action.

### `/staff/settings` — Users, activity log, printing

```text
┌ rail ┬ SETTINGS / contextual action           ┐
│     ├ sliding tabs: Users | Activity | Printing│
│     ├ shared table/list surface                │
│     └ forms or preview contained in work area │
└─────┴────────────────────────────────────────┘
```

Printing remains strictly an on-screen settings/preview concern here: do not modify print markup, templates, CSS, output, or physical printer behavior.

**What you will see**
- A compact staff header in place of an oversized banner.
- Users, activity, and printing sharing the same tabs and table/list hierarchy.
- A clearer printing configuration preview without any change to the actual print output.

### `/staff/analytics` — Analytics

```text
┌ rail ┬ ANALYTICS / existing date filters       ┐
│     ├ KPI strip                                │
│     ├ chart cards: labeled axes + legend      │
│     └ responsive data table / insight list    │
└─────┴────────────────────────────────────────┘
```

**What you will see**
- Metrics aligned in one dashboard-like hierarchy with tabular values.
- Charts with restrained semantic colors, visible labels, and a concise legend.
- Tablet-friendly cards and tables that do not depend on red alone to distinguish series.

### `/staff/reservations` — Tables, Catering, Pickup, calendar and list

```text
┌ rail ┬ RESERVATIONS / date / quick actions    ┐
│     ├ tabs: Tables | Catering | Pickup        │
│     ├ mode/filter row: List | Calendar        │
│     ├ status summary chips                    │
│     ├ booking rows / calendar                 │
│     └ detail opens shared drawer              │
└─────┴────────────────────────────────────────┘
```

Keep existing query parameters (`view=tables`, `view=catering`, `view=pickup`), modes, filters, and reservation details. Calendar and list are two presentations of the same underlying data and functionality.

**What you will see**
- Tables, Catering, and Pickup in one clear, animated tab system.
- List/calendar mode and status filters separated into a purposeful control bar.
- Booking rows with time, party, and status hierarchy; details open in the same polished drawer.

### `/staff/catering` — Catering management / role-dependent reservations

```text
┌ rail ┬ CATERING / role-aware context           ┐
│     ├ status and date filters                  │
│     ├ event rows / next action                 │
│     └ selected event details in shared drawer │
└─────┴────────────────────────────────────────┘
```

The audit notes this route may render catering or dine-in reservations depending on role. Preserve that existing role-dependent behavior and present each resulting view using the shared reservations language.

**What you will see**
- A consistent event-management shell for both permitted role views.
- Event/booking status and dates visually prioritized over decorative surfaces.
- The same filters, chips, row density, and detail drawer as Reservations.

### `/staff/catering/photos` — Catering option photos

```text
┌ rail ┬ CATERING PHOTOS / upload action         ┐
│     ├ editorial but compact image grid         │
│     └ upload/edit/delete state via shared modal│
└─────┴────────────────────────────────────────┘
```

**What you will see**
- A consistent image grid with stable crops and clear option labels.
- Upload and destructive actions that are visually distinct and keyboard accessible.
- Shared progress, empty, error, and confirmation states rather than one-off photo UI.

### `*` — Not found

```text
┌───────────────────────────────────────────────┐
│ quiet Katana mark / “Page not found”          │
│ short explanation / [Return to staff home]    │
└───────────────────────────────────────────────┘
```

**What you will see**
- An intentional branded recovery screen, not an unstyled fallback.
- One clear explanation and one route-safe recovery action.
- The same typography, focus, and motion system as the staff shell.

### Redirect-only routes

These remain redirects and are not redesigned as standalone screens: `/staff/pos/dining`, `/staff/kitchen`, `/staff/takeout`, `/admin/unlimited-settings`, `/staff/reservations/pending`, `/staff/reservations/calendar`, and `/staff/catering/dashboard`. Their destination appearance follows the page they already resolve to.

## 5. Before / after: visible change by page

| Page / view | Before (audit baseline) | After (proposed direction) |
|---|---|---|
| Customer Home `/` | Existing hero and compact experience cards; mixed title treatment | Full-bleed food editorial hero, oversized display type, three image-led task entries |
| Customer Menu `/menu` | Familiar menu grid and category controls | Featured dish, scroll-spy slice indicator, rich image cards, shared item sheet |
| Pickup `/takeout` | Pickup-specific blocks and cart presentation | Explicit task/progress hierarchy, split workspace/cart, intentional mobile cart sheet |
| Reserve hub `/reserve` | Basic choice page | Editorial hero and two contrasting booking/status choices |
| Reservation form `/reserve/book` | Long form with limited grouping | Clearly grouped/stepped visual hierarchy and thumb-reachable action bar |
| Reservation status `/reservation/status` | Split-brand status treatment and bespoke exit effect | Unified lookup/result card, clear progress and shared route transitions |
| Payment return/reference | Route-specific payment states | One shared, typography-led state composition with calm failure treatment |
| Catering intro `/catering` | Existing intro and event imagery | Full-width event photography and editorial offering sequence |
| Catering booking `/catering/book` | Long form and independent card treatments | Guided form sections plus a coherent responsive summary |
| Catering inquiry `/catering/inquiry` | Standalone form | Focused form composition and matching in-place success state |
| Feedback `/feedback` | Existing rating and form hierarchy | Prominent accessible rating, concise form, refined confirmation |
| Staff shell | Inconsistent sidebar and page-level styling | Consistent rail, top bar, content canvas, and active slice indicator |
| Staff login | Long ambient motion and separate styling | Ink/washi identity, focused auth card, fast feedback |
| Staff dashboard | Separate module styles and inconsistent metric hierarchy | KPI strip, SVG sparklines, alert lane, activity timeline |
| Inventory | Dense tools/tables with drifting surfaces | Stock bars, alert chips, coherent tools, responsive labeled rows |
| Inventory read-only | Inventory UI with role-dependent omissions | Same inventory composition with explicit read-only identity |
| POS | Existing functional structure with inconsistent page styling | Same protected structure; sharper menu/cart/table hierarchy and refined states |
| POS history | Table/filter layout varies from other staff areas | Shared filter toolbar, status chips, responsive transaction cards |
| Unlimited settings | Basic settings composition | State-first grouped controls and clear save/warning feedback |
| Staff settings | Oversized banner and tab-specific treatments | Compact header and unified Users/Activity/Printing surfaces |
| Analytics | Independent chart/table styling | Dashboard-aligned metrics, labeled charts, responsive data |
| Reservations tables/list | Filters, tabs, rows and calendar have uneven hierarchy | Shared tabs, mode controls, status chips, readable rows and drawer |
| Reservations catering/pickup | Query variants of reservation UI | Same deliberate hierarchy with active view clearly surfaced |
| Catering management | Role-dependent view and independent treatments | Shared event/reservation list and detail drawer; role behavior unchanged |
| Catering photos | Separate photo/upload presentation | Stable editorial grid and shared upload/delete states |
| Not found `*` | Existing fallback link | Branded recovery message and clear action |

## 6. Motion system

One motion vocabulary applies to customer and staff pages, overlays, tabs, toasts, and back navigation. Route direction changes the vector, not the duration, easing, or visual character.

| Pattern | Duration / easing | What moves |
|---|---|---|
| `route-forward` | 220 ms, `cubic-bezier(.16,1,.3,1)` | Incoming page fades in and moves up 8 px; outgoing page fades without delaying interaction |
| `route-back` | 220 ms, same curve | Exact spatial reverse of forward; browser Back, in-app Back, and home navigation use the same rule |
| `shared-image` | 240 ms, same curve | Matching image crop/title crossfade/transform through View Transitions API when safe; immediate visual fallback otherwise |
| `slice-indicator` | 180 ms, `cubic-bezier(.2,.8,.2,1)` | One active underline translates between tabs/nav/category labels |
| `sheet-enter/exit` | 240/180 ms | Backdrop fades; sheet translates vertically; swipe dismissal only for eligible customer sheets |
| `dialog-enter/exit` | 220/160 ms | Backdrop opacity and panel translate/opacity; no width/height animation |
| `list-arrive` | 180 ms, 24 ms stagger, max 5 | Visible rows translate 6 px and fade; no long-list cascade |
| `press` | 110 ms | Action surface scales to .98 and returns; no layout change |
| `add-confirm` | 180 ms | Add control and cart cue use a short opacity/scale acknowledgment; cart layout does not jump |
| `number-change` | 180 ms | Digits crossfade/translate within a fixed-width tabular numeral slot |
| `toast` | 180 ms | Toast fades and translates 8 px |
| `skeleton` | 1.2 s loop | Low-contrast shimmer via transform only; static surface under reduced motion |

**View Transitions API:** Use only for same-origin route transitions and selected image-to-detail morphs when the API is present, the user has not requested reduced motion, and the route can become interactive immediately. Feature-detect support; do not polyfill. The fallback uses the same CSS fade/transform pattern. Do not keep the old page interactive over the new route or delay navigation waiting for an animation.

**Swipe dismissal:** Only dismiss a customer sheet that is explicitly dismissible. Require a clear down gesture starting on the sheet handle/header; preserve scroll gestures, focus behavior, and a visible close button. Dialogs and required checkout/payment steps are not swipe-dismissed. Do not add a gesture dependency for this pattern.

**Performance and accessibility:** Animate only `transform` and `opacity`; do not animate layout, dimensions, shadows, or filters. Avoid per-frame JS and unbounded stagger. Under `prefers-reduced-motion: reduce`, remove spatial movement, shared morph, shimmer, stagger, and number rolling; show the final state immediately or use a short opacity fade (≤80 ms). Keep visible focus and announce state changes semantically. Validate route/back, sheets, and POS under CPU throttling; no transition may block a flow.

## 7. Page-level before/after and approval checklist

The page matrix in section 5 is the approval contract. A build is not acceptable if the result can be mistaken for the audit baseline at a glance. Every page group must show before/after at phone, tablet, and desktop before review. Images must remain stable in aspect ratio and lazy-loaded where appropriate. Staff must remain dense, calm, high contrast, and usable with keyboard/touch.

### Implementation boundaries

- No behavior/API/validation/route change.
- No print output changes, including print CSS, templates, previews that affect output, or printer configuration behavior.
- Preserve tested accessible names or update the relevant tests in the same phase.
- Preserve POS order path tabs scrolling away, pinned menu header, compact cart, table board, drag/drop, and session popup.
- No new dependency is required by this direction. Use plain CSS and inline SVG for motion/chart details. Any later dependency proposal must state measured bundle impact before installation and receive approval if outside the explicitly allowed animation/font scope.
- Implement in reviewed groups; after each group, run build/tests and provide side-by-side before/after screenshots at phone, tablet, and desktop. Stop for approval before the next group.
