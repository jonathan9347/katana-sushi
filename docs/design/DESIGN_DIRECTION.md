# Katana Sushi Unified Design Direction

**Status:** Approved
**Scope:** Customer application and staff interface
**Print output:** Explicitly excluded and unchanged

## 1. Concept and mood

### Brand concept

Katana Sushi should feel restrained, warm, precise and crafted. The system is inspired by a modern Japanese dining room: washi-like white surfaces, ink-black structure, deep lacquer red, thin dividers, careful spacing and a seigaiha motif used as a quiet brand texture.

The visual system should avoid:

- Decorative red gradients everywhere
- Oversized glow effects
- Busy restaurant imagery in operational screens
- Long animated entrances
- Excessively rounded “consumer toy” panels
- Dense gray-on-gray staff layouts

### Customer app

- Appetizing and image led
- Mobile first
- Short, clear purchase/reservation decisions
- Large product photography with restrained metadata
- Warm blush and washi surfaces
- Strong red only for primary actions, favorites and key emphasis
- Comfortable 44 px touch targets
- Prominent progress and confirmation in reservation, catering and pickup flows

### Staff interface

- Dense but readable
- Fast and predictable
- Tablet-first operating layouts
- Neutral surfaces with red reserved for active/navigation/primary actions
- Ink text and clear status colors
- Information at a glance before decorative imagery
- Sticky workflows that preserve POS and table context
- 44 px minimum interactive targets on touch devices, while allowing compact 36-40 px display-only/in-table controls where explicitly approved

### Seigaiha/wave pattern

Use the wave in three controlled contexts only:

1. Staff/sidebar brand band
2. Header/section hero or empty brand banner
3. Small brand detail in login/logout or major confirmation

Do not place the wave behind every card or every staff page.

## 2. Design tokens

## 2.1 Color roles

The proposed role names should replace the existing scatter of values.

| Token | Proposed value | Use |
|---|---|---|
| `--color-brand-700` | `#8F161C` | Hover/pressed dark red |
| `--color-brand-600` | `#9B1D20` | Primary staff/restaurant red |
| `--color-brand-500` | `#B3202A` | Primary customer red |
| `--color-brand-100` | `#FBEAEA` | Red tint/background |
| `--color-washi` | `#FBF8F1` | Warm app background |
| `--color-surface` | `#FFFFFF` | Cards/dialogs/panels |
| `--color-surface-muted` | `#F7F5F5` | Staff canvas and secondary surfaces |
| `--color-surface-strong` | `#EEE8E8` | Subtle selected/hover area |
| `--color-ink` | `#201A18` | Primary text |
| `--color-text-muted` | `#5B5550` | Secondary text |
| `--color-border` | `#D8CFCD` | Standard border |
| `--color-border-strong` | `#BDB2AF` | Focus/divider emphasis |
| `--color-success` | `#17643A` | Success text |
| `--color-success-bg` | `#E8F3EC` | Success badge/panel |
| `--color-warning` | `#714200` | Warning text |
| `--color-warning-bg` | `#FFF1D6` | Warning badge/panel |
| `--color-danger` | `#8F161C` | Destructive text |
| `--color-danger-bg` | `#FBE8E8` | Danger badge/panel |
| `--color-info` | `#17566E` | Informational text |
| `--color-info-bg` | `#E7F1F6` | Informational badge/panel |

### AA contrast checks

Calculated proposals:

- `#8F161C` on `#FBF8F1`: 8.61:1
- `#B3202A` on `#FBF8F1`: 6.27:1
- `#201A18` on `#FBF8F1`: 16.20:1
- `#5B5550` on `#FBF8F1`: 6.92:1
- `#17643A` on `#FBF8F1`: 6.78:1
- `#714200` on `#FBF8F1`: 7.98:1
- `#17566E` on `#FBF8F1`: 7.64:1
- White on `#B3202A`: should remain at least 6:1
- White on `#9B1D20`: should remain at least 7:1

The focus ring should be `#8F161C` with a 3 px outline and 2 px offset. Dark customer mode should use a separate surface/text pair and not simply invert all brand shades.

## 2.2 Typography

Recommended font pairing:

- Customer display: Syne
- Customer and staff body: Zen Kaku Gothic New
- Alternative if one font stack is required: Inter or the existing system stack

Reason: Syne already works for brand/display, Zen Kaku already supports Japanese/Katakana-adjacent design, and staff screens need more tabular, compact legibility.

Recommended implementation:

- Keep Syne for brand, headings and major editorial moments.
- Use one body family, Zen Kaku Gothic New, across both customer and staff.
- Use system numeric/tabular variants where supported.
- Retire Fraunces and Manrope in redesigned pages unless there is an approved editorial exception.
- No dependency is required. The existing Google Fonts loading can remain initially, but font requests should be limited to two families and required weights.

| Role | Size/line height | Use |
|---|---:|---|
| `display-1` | 44/1.05 | Editorial hero |
| `display-2` | 36/1.08 | Page/section hero |
| `heading-1` | 28/1.15 | Major page heading |
| `heading-2` | 22/1.20 | Card/page section |
| `heading-3` | 18/1.25 | Modal/list heading |
| `body-lg` | 16/1.5 | Feature/long copy |
| `body` | 14/1.45 | Default UI |
| `body-sm` | 12/1.40 | Metadata/helper |
| `label` | 12/1.20 | Labels, chips, eyebrows |
| `data` | 14/1.35, tabular | Tables, totals and prices |

Minimum visible text: 12 px for operational UI. Avoid 9-11 px labels on phone/tablet.

## 2.3 Spacing

Use an 4 px base scale:

`2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80`

| Use | Space |
|---|---|
| Icon gap | 8 |
| Input to helper | 6 or 8 |
| Card internal | 16 or 20 |
| Card gap | 16 |
| Section gap | 32 or 40 |
| Page padding desktop | 24 or 32 |
| Page padding phone | 16 |
| Dialog padding | 20 or 24 |

## 2.4 Radius

| Token | Value | Use |
|---|---:|---|
| `radius-sm` | 6 px | Dense table/control |
| `radius-md` | 10 px | Buttons, inputs, chips |
| `radius-lg` | 16 px | Cards, panels |
| `radius-xl` | 24 px | Mobile/customer feature surfaces |
| `radius-pill` | 999 px | Pills/status only |

Avoid 8 px and 28 px variants; migrate them to the scale.

## 2.5 Elevation

| Token | Use |
|---|---|
| `shadow-none` | Flat tables/inline sections |
| `shadow-1` | `0 1px 2px rgba(32,26,24,.06)` cards |
| `shadow-2` | `0 6px 18px rgba(32,26,24,.08)` menus/popovers |
| `shadow-3` | `0 12px 32px rgba(32,26,24,.14)` dialogs/drawers |
| `shadow-4` | `0 18px 48px rgba(32,26,24,.18)` temporary emphasis |

No decorative glow. Cart, sidebar and critical dialogs may use shadow-2/3.

## 2.6 Z-index

| Token | Value |
|---|---:|
| `z-base` | 0 |
| `z-sticky` | 20 |
| `z-dropdown` | 40 |
| `z-overlay` | 50 |
| `z-dialog` | 60 |
| `z-drawer` | 70 |
| `z-toast` | 80 |
| `z-system` | 90 |

The existing 100/70/60 combinations should be replaced with named tokens.

## 2.7 Breakpoints

| Name | Width |
|---|---:|
| Phone small | 320 px |
| Phone | 390 px |
| Tablet portrait | 768 px |
| Tablet landscape | 1024 px |
| Desktop | 1280 px |
| Wide | 1536 px |

Staff breakpoints should prioritize 768/1024. Customer breakpoints should prioritize 390/768/1024.

## 3. Component specifications

### Buttons

- `primary`: brand 600, white, 44 px touch height
- `secondary`: white, border strong, ink text
- `ghost`: transparent, ink text
- `danger`: danger surface or brand 700
- `link`: brand text, underline on hover/focus
- `icon`: 44 x 44 px
- `compact desktop`: 36-40 px only in desktop dense tables
- States: hover, pressed, focus, disabled, loading
- Loading: label remains readable and spinner is Lucide, not a layout-shifting label replacement
- Minimum contrast: text/background 4.5:1

### Inputs

- Height: 44 px on touch, 40 px desktop-dense only
- Radius: 10 px
- Border: border token
- Background: surface
- Placeholder: muted token
- Focus: 2 px ring and 3 px outline offset
- Error: danger border plus text/icon, never color alone
- Labels remain visible rather than placeholder-only

### Native/select/searchable select

- Native select: 44 px touch
- Searchable combobox: 44 px trigger
- Options: 44 px minimum row
- Portal list max height: 288 px
- Open direction: above or below based on available viewport
- Arrow/clear controls: 44 px
- Keyboard: Arrow, Enter, Escape, Tab and active-descendant behavior
- The inventory searchable material select should show material, unit and stock context where useful
- Empty search state: clear “No matching material”

### Tabs

- 44 px on touch
- Selected state: brand text + 2 px bottom rule or solid brand tab
- Do not use a filled pill and underline simultaneously
- Arrow keys, Home and End behavior
- Horizontal overflow with scroll snap on narrow screens

### Chips

- 32-36 px desktop; 40-44 px touch
- Selected: dark ink or brand surface with white text
- Unselected: muted surface and border
- Use one status vocabulary rather than category-specific colors

### Cards

- Radius: 16 px
- Border: hairline by default
- Shadow: shadow-1; elevated cards only when interactive or hovered
- Card headers align with 16/20 px internal padding
- No random gradients or 28 px radii

### Dialogs

- Shared max-width rules: 480, 640, 800, 1060 px
- 24 px content radius on customer mobile; 16 px desktop/staff
- Backdrop: ink at 48-52% opacity
- Header sticky, footer sticky
- Close target: 44 px
- Focus trap and return-focus behavior retain
- Mobile: bottom-sheet/drawer behavior only where appropriate

### Drawers

- Customer: right drawer or bottom sheet
- Staff: right drawer
- 280 ms max enter/exit
- Backdrop and sheet animate in one sequence
- Header, body and footer independently scroll correctly

### Toasts

- Bottom-right desktop, bottom-center phone
- 44 px high minimum content area
- Success/surface, danger, warning and info variants
- 180-240 ms enter/exit
- Close target: 44 px
- Auto-dismiss only for low-risk confirmation

### Tables and lists

- Desktop table header: 12 px label, 44 px row minimum
- Sticky header for long staff tables
- At 768 px: convert dense operational tables to cards or labeled rows
- At 390 px: one record/card, grouped key-value fields
- Numeric columns align right and use tabular numbers
- Never squeeze 6+ columns below readable width

### Badges

- Neutral: gray/ink
- Success: green
- Warning: amber
- Danger: red
- Info: blue
- 12 px text, 4 px horizontal radius/padding? radius pill only for status

### Skeletons

- Use a pale surface shimmer or flat pulse
- Respect reduced motion
- Keep the final layout dimensions stable
- Do not introduce layout shift
- Shared dashboard/sales skeleton, shared table row skeleton and shared card grid skeleton

### Empty states

- 24 px icon/art
- Heading 18-22 px
- One concise sentence
- One primary action and, if needed, one secondary action
- Do not use oversized floating art inside dense staff tables

### Menu product card

- Image-led
- 16 px radius
- Category and favorite treatment in the top layer
- Name 18 px, price 14 px, description 12-14 px
- 44 px add action
- Sold-out state remains readable and no hover-only meaning
- Two columns at 390 px are acceptable only if names remain readable; otherwise switch to one column around 350 px

### Cart panel

- Sticky desktop panel
- Bottom/side sheet on phone if it improves flow
- Preserve the existing compact cart behavior and drag/drop
- 44 px quantity controls
- Prominent total with 22 px price
- Disabled confirmation remains legible

### Table tile

- 16 px radius
- Clear table number
- State encoded with icon/text, not only color
- 44 px minimum on touch
- Available/occupied/unavailable states use semantic color plus label
- Drag affordance is visible and keyboard alternatives remain

### Material searchable select

- Search, clear and option rows have 44 px touch target
- Show material name as primary label
- Show unit and on-hand quantity as secondary text
- Keep option labels one line or wrap without clipping
- Keyboard active row uses brand tint plus focus ring

## 4. Motion system

### Durations

| Pattern | Duration |
|---|---:|
| Micro hover/press | 120-160 ms |
| Toast | 180 ms |
| Page enter | 220 ms |
| Page exit | 160 ms |
| Dialog/drawer | 220-260 ms |
| List items | 180 ms staggered by 30 ms |
| Spinner | 850 ms loop |
| Skeleton | 1.3-second shimmer |

Use no animation longer than 260 ms for routine navigation, form or POS interaction. Long brand/login/celebration sequences are non-operational exceptions and should remain optional.

### Easing

- Standard: `cubic-bezier(.2,.8,.2,1)`
- Enter: `cubic-bezier(.16,1,.3,1)`
- Exit: `cubic-bezier(.4,0,1,1)`
- Press: `cubic-bezier(.4,0,.2,1)`

Only transform and opacity should animate for new UI patterns. Width, height, top/left and layout properties should not animate.

### Named patterns

#### `page-enter`

- Opacity 0 to 1
- TranslateY 8 px to 0
- 220 ms

#### `page-exit`

- Opacity 1 to 0
- 160 ms

#### `back-navigation`

- Exit left 6 px and enter previous content from right 8 px
- Forward navigation reverses direction
- Browser Back must resolve to the same pattern

#### `dialog-enter`

- Backdrop opacity
- Panel opacity and translateY 12 px/scale .98
- 220 ms

#### `drawer-enter`

- Backdrop opacity
- Drawer transform X 100% or Y 100%
- 260 ms

#### `list-enter`

- Opacity and translateY 6 px
- 180 ms
- 30 ms stagger, max 5 visible items

#### `card-press`

- Transform scale(.98)
- 120 ms
- Return immediately on release

#### `toast-enter`

- Opacity and translateY 8 px
- 180 ms

#### `skeleton-shimmer`

- Transform-based shimmer
- 1.3-second loop

### Reduced motion

- Remove page exits/enters; use 1-frame/0 duration
- Remove stagger
- Remove float, confetti and decorative movement
- Convert status feedback to an immediate static state
- Leave essential spinners where needed
- `@media (prefers-reduced-motion: reduce)` must be present at the shared component level

## 5. Page-by-page redesign notes

### Customer app

#### `/`

- Keep the hero image-led and direct
- Reduce 11-second typing/caret as a decorative-only fallback
- Make choose-your-experience cards more compact and uniform
- Use one customer card, type and CTA language
- Keep location and footer information, but improve mobile density

#### `/menu`

- Keep category navigation sticky
- Standardize two-column/one-column product grid behavior
- Make add/favorite actions explicit at touch sizes
- Use a stable menu skeleton
- Replace the 700 ms curtain and 1.6-second progress with a shared page enter, unless brand-approved first-entry needs it
- Preserve menu search, drawer and highlight behavior

#### `/takeout`

- Keep menu, schedule and cart contexts visible
- Increase line-item quantity controls to 44 px
- Standardize bottom sheet behavior on phone
- Preserve pickup time and customer fields
- Remove repeated pickup-specific card treatments in favor of shared primitives

#### `/reserve`

- Keep the direct reservation choice
- One standard hero and action-card layout
- Clear whether booking or status is next

#### `/reserve/book`

- Keep the field order and reservation logic
- Split long forms into a clear section/step hierarchy
- Error summary, labels and inline validation need consistent styles
- Sticky bottom CTA on phone

#### `/reservation/status`

- Replace the split-brand sidebar with a responsive status layout
- Preserve stepper meaning and reference search
- Use the shared result, loading and retry patterns
- Replace bespoke home ripple/wipe with shared back-navigation

- Do not use confetti or decorative motion for financial failure

#### `/catering`

- Keep a concise editorial introduction
- Use a unified customer action card
- Preserve package/event imagery

#### `/catering/book`

- Use a long-form section layout, not many unrelated card styles
- Package, event, venue and contact sections need consistent labels
- Sticky summary/next action on phone

#### `/catering/inquiry`

- Short, clear form
- Shared input and submit styles
- Preserve successful submission feedback

#### `/feedback`

- Improve rating and form hierarchy
- Use shared controls and success state
- Keep the customer flow lightweight

### Staff interface

#### `/staff/login`

- Keep staff brand and authentication feedback
- Reduce ambient login animation and replace 24-second loops with small static/brand details
- Preserve validation and success scenes
- Ensure the login form remains readable on 768 px and phone

#### `/staff/dashboard`

- Unified role-aware dashboard with common card, header and metric styles
- Keep operational quick stats above lower widgets
- Use shared skeleton and error patterns
- 768 px uses 2-column or stacked cards; 1024 px uses compact 3-column grid

#### `/staff/inventory`

- Consolidate red/white/gray cards
- Keep Stock, Reservations and Movements tabs
- Stock tools use 44 px touch targets
- Materials and stock tables convert to labeled cards at 768 px
- Searchable material select remains keyboard complete

#### `/staff/inventory/read-only`

- Use the same inventory page shell
- Clearly distinguish read-only/no edit controls
- Preserve inventory visibility

#### `/staff/pos`

- This is the highest-priority staff redesign
- Preserve menu, table-board, cart, payment and drag/drop behavior
- On tablet: prioritize menu and cart, with table board in a modal
- On phone: one task at a time, no permanently squeezed three-column layout
- Keep sticky menu header and compact cart behavior
- Reuse table tile, menu card, cart and dialog specs

#### `/staff/pos/history`

- Keep filters compact
- Table/card response at 768 px
- Sticky filter area and transaction totals
- Use shared status and action patterns

#### `/staff/pos/unlimited-settings`

- Simple settings/card layout
- Clear guard and warning states
- 44 px touch controls

#### `/staff/settings`

- Reduce the oversized banner for phone/tablet
- Use consistent Tabs
- User table, activity table and printing preview use shared card/list patterns
- Printing preview remains on-screen UI only and must not alter print templates

#### `/staff/analytics`

- Align chart cards, metric cards and tables with staff dashboard tokens
- Tables convert into cards at 768 px
- Use restrained red and semantic chart colors

#### `/staff/reservations`

- Keep Tables/Catering/Pickup tabs and existing query parameters
- Standardize stat cards, filters and list rows
- List/Calendar modes remain obvious
- Booking drawer/modal gets shared drawer/dialog motion and focus

#### `/staff/catering`

- Admin and event-coordinator views use a shared shell
- Keep catering menu and action states aligned with reservation pages
- Avoid independent cream/Fraunces palette drift

#### `/staff/catering/photos`

- Use a consistent card grid and upload dialog
- Clear delete/loading/error states

## 6. Phased implementation order

### Phase 1: Foundation

- Add shared CSS variables/tokens
- Consolidate shared button, input, select, card, dialog and tabs
- Introduce focus and touch rules
- Create shared motion keyframes and reduced-motion fallback
- Do not change print CSS or templates

### Phase 2: Staff shell

- Sidebar and staff layout
- Dashboard
- Settings
- Shared toasts, skeletons and empty states

### Phase 3: Staff operations

- POS
- Table board
- Cart
- Existing table and Unlimited workflows
- Reservations/pickup

### Phase 4: Staff data screens

- Inventory
- Analytics
- POS history
- Catering management

### Phase 5: Customer shell

- Navigation
- Home
- Menu
- Shared customer cards/buttons/forms

### Phase 6: Customer transactions

- Pickup
- Reservation
- Catering
- Status/payment/feedback

### Phase 7: Visual QA

- Desktop, 1024, 768 and 390 widths
- Keyboard-only walkthrough
- Reduced motion
- Long text and empty/loading/error states
- Existing Playwright suite

## 7. Risks

- A single font consolidation could alter layout measurements and tests.
- Touch target increases may conflict with existing 768 px layouts and require targeted responsive adjustments.
- Staff and customer themes share Tailwind utility names and global overrides that can leak across routes.
- Inventory edits and existing work in the tree must remain untouched.
- POS drag/drop, sticky header, compact cart and keyboard flows are fragile and should be preserved behind CSS/component-only changes.
- Print components are currently in the shared frontend; implementation must explicitly exclude `printLayout.ts`, `receiptTemplates.ts`, `printConfig.ts` and print tests.
- Some animated login/logout flows are heavily branded and must not be flattened without user approval.
- Existing route and public component signatures must remain stable.
- Unifying every page can cause high diff volume; phases should be rolled out page by page.
- Mock-only audit screenshots cannot replace real populated-state visual review.
