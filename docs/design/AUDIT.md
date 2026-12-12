# Katana Sushi UI/UX Inventory and Audit

## Scope and method

This is a documents-only redesign baseline. It does not change print output, backend behavior, data, routes, or business logic.

The Playwright audit was captured against the existing dev server at IPv6 loopback, with API routes mocked in-browser and no database access. It covered 45 route or view scenarios at:

- Desktop: 1440 x 1000
- Tablet: 1024 x 768
- Tablet: 768 x 1024
- Phone: 390 x 844

The audit produced 180 JPEG screenshots under `frontend/test-results/design-audit/`, which is git-ignored by `frontend/test-results/`.

Mocked captures showed several API-shape gaps in the audit harness: dashboard, reservation-hours, analytics, and yield views rendered error or fallback states instead of complete populated datasets. Those gaps are recorded here as audit limitations, not as application defects. The routes and component structure are still observable.

## Route inventory

### Customer application

| Route | Page component | Notes |
|---|---|---|
| `/` | `CustomerHome` | Home and footer |
| `/menu` | `Menu` | Customer menu and menu drawer |
| `/takeout` | `TakeoutOrder` | Pickup ordering |
| `/reserve` | `ReserveHub` | Reservation entry |
| `/reserve/book` | `TableReservationForm` | Dine-in booking |
| `/reservation/status` | `ReservationStatus` | Lookup and status |
| `/catering` | `CateringReservationIntro` | Catering entry |
| `/catering/book` | `CateringReservation` | Catering booking |
| `/catering/inquiry` | `CateringInquiry` | Catering inquiry |
| `/feedback` | `Feedback` | Customer feedback |

There is no route-level page transition component. Navigation currently uses:

- React Router route changes
- `main.tsx` `window.scrollTo({ top: 0, ... })` on pathname change
- A menu-only 450 ms home fade for `menuPageTransition`
- A 700 ms menu/home curtain in the menu page
- A red ripple/wipe and arrow-out animation in reservation status
- Individual pickup, catering, and reservation form success or dialog animations

This means forward, browser-back, and explicit “Home” navigation do not share one page-transition system.

### Staff application

| Route | Page component | Access/behavior |
|---|---|---|
| `/staff/login` | `Login` | Staff authentication |
| `/staff/dashboard` | `Dashboard` | Role-aware admin/staff dashboard |
| `/staff/inventory` | `InventoryPage` | Admin/inventory-manager stock and tools |
| `/staff/inventory/read-only` | `InventoryPage readOnly` | Admin/inventory-manager/chef read-only view |
| `/staff/pos` | `PosPage` | POS, table board, cart and checkout |
| `/staff/pos/dining` | Redirect | Replaced by `/staff/pos` |
| `/staff/kitchen` | Redirect | Replaced by `/staff/pos` |
| `/staff/takeout` | Redirect | Redirected to `/staff/reservations?view=pickup` |
| `/staff/pos/history` | `PosHistory` | Transaction history |
| `/staff/pos/unlimited-settings` | `UnlimitedSettings` | Admin unlimited-dining settings |
| `/admin/unlimited-settings` | Redirect | Replaced by staff unlimited-settings route |
| `/staff/settings` | `SettingsPage` | Admin settings |
| `/staff/analytics` | `AnalyticsPage` | Admin/inventory analytics |
| `/staff/reservations` | `DineInReservations` | Tables view by default |
| `/staff/reservations?view=catering` | `DineInReservations` | Catering view |
| `/staff/reservations?view=pickup` | `DineInReservations` | Pickup view |
| `/staff/reservations/pending` | Redirect | Replaced by `/staff/reservations` |
| `/staff/reservations/calendar` | Redirect | Replaced by `/staff/reservations` |
| `/staff/catering` | `CateringReservations` or `DineInReservations` | Role-dependent catering or dine-in |
| `/staff/catering/photos` | `CateringOptionPhotos` | Admin-only catering photos |
| `/staff/catering/dashboard` | Redirect | Replaced by `/staff/catering` |
| `*` | Not-found state | Existing fallback link |

### Staff page subviews

- Inventory: Stock, Reservations, Movements
- Stock: Materials, Stock In, Waste disposal, Menu products, Yield estimator, Conversion rules
- POS: Takeout, reservation, dine-in walk-in, existing table, pickup, payment, table board, history
- POS existing table: regular cart, Unlimited session, rounds, bill preview and checkout
- Reservations: Tables, Catering, Pickup
- Reservations Tables: list, calendar, status filters and date filters
- Settings: Users, Activity log, Printing
- Dashboard: role-specific dashboard cards and notifications

## Shared component inventory

### Layout

- `components/layout/CustomerNav.tsx`
- `components/layout/CustomerMenuSearch.tsx`
- `components/layout/Sidebar.tsx`
- `components/layout/SectionNav.tsx`
- `components/layout/Footer.tsx`
- `components/layout/BackToHome.tsx`
- `components/layout/ProtectedRoute.tsx`
- `components/layout/LogoutAnimation.tsx`

### Shared UI

- `components/ui/button.tsx`
- `components/ui/card.tsx`
- `components/ui/dialog.tsx`
- `components/ui/tabs.tsx`
- `components/ui/select.tsx`
- `components/ui/table.tsx`
- `components/ui/Chip.tsx`
- `components/ui/Drawer.tsx`
- `components/ui/SearchableSelect.tsx`
- `components/ui/ToastViewport.tsx`
- `components/ui/MiniCalendar.tsx`
- `components/ui/ReservationDetailsModal.tsx`
- `components/ui/ReservationReceipt.tsx`
- `components/ui/BookingDetailsDrawer.tsx`

### Domain components

- Dashboard components: `components/dashboard/`
- Settings components: `components/settings/`
- Inventory components: `components/inventory/`
- POS components: `components/pos/`
- Catering components: `components/catering/`
- Dine-in components: `components/dinein/`

## CSS and styling approach

- Tailwind CSS is installed and used heavily through utility classes.
- Custom global styling lives mainly in `src/index.css`.
- Page-specific CSS files are used for customer reservations, pickup, catering and staff POS/login/settings/inventory/analytics.
- Several staff areas use `src/styles/staff-redesign.css` as a second visual system.
- Shared UI primitives use Tailwind utility strings directly.
- Dark mode exists in the customer app; staff is forcibly set to light in `StaffPage`.
- There is no centralized component design-token stylesheet. Tokens are duplicated across customer, staff, POS, inventory and booking CSS.
- Tailwind breakpoints exist for 320, 640, 768, 1024, 1280 and 1536 px.
- Tailwind utility and custom CSS cascade together, making visual precedence difficult to audit.

## Fonts

- Customer body: Zen Kaku Gothic New
- Customer display: Syne
- Staff: Figtree, Inter or Segoe UI depending on the stylesheet
- Reservation status: Fraunces plus Inter
- Catering/pickup/localized sections: Manrope and inherited local fonts
- The fonts are loaded from Google Fonts in `frontend/index.html`, plus an additional Reservation Status CSS `@import`.
- Result: the customer app currently uses Syne/Zen Kaku, while staff pages use Figtree/Inter/Segoe UI, and individual flows add Fraunces/Manrope. This is the largest type-system inconsistency.

No font dependency package is required. Consolidating the existing Google Fonts or bundling them would be a hosting/asset decision rather than a dependency change.

## Icon set

- `lucide-react` is the shared icon library.
- Icons are used consistently as stroke SVGs in navigation and actions.
- Several page-specific sections also use inline SVG for waves, logos and decorative backgrounds.
- Icon stroke weight is not uniform; examples use 1.8, Tailwind defaults and custom CSS.
- Some touch controls rely on icon-only actions with a 32 px or 33 px desktop hit area rather than a 40-44 px tablet target.

## Current palette

The brand currently uses several near-red values rather than one token:

| Role | Representative values |
|---|---|
| Deep red | `#7F1219`, `#8F161C`, `#8A1719`, `#9B1D20`, `#A82E27`, `#C8202F` |
| Bright red | `#B3202A`, `#C62D30`, `#DC2626`, `#EF4444`, `#FF6B6F` |
| Ink | `#1C2030`, `#201A18`, `#1A0E10`, `#050505`, `#0F172A` |
| Customer surface | `#FBF9F9`, `#FFFFFF`, `#F7EEEE`, `#211618` in dark mode |
| Border | `#E7DCDD`, `#ECE7E8`, `#F1EBEB`, `#E4E6EC` |
| Muted text | `#5B6275`, `#687080`, `#6A7185`, `#74696A` |
| Success | `#14633A`, `#17643A`, `#2E8B57`, `#4CC38A` |
| Warning | `#714200`, `#724900`, `#D98B0F`, `#F0B04A` |
| Info | `#17566E`, `#2F6F92`, plus several blue-gray values |
| Danger tint | `#FBEAEA`, `#FBE8E8`, `#FFF0F0`, `#FDE1E1` |

The seigaiha/wave motif appears in headers, sidebar surfaces and settings banners, but is implemented in separate inline SVG/CSS patterns with differing sizes, opacity and colors.

## Animation and transition inventory

### Customer app

- Global theme/body background and text transitions: 200 ms
- Customer nav and filter-tab transitions: 160-200 ms
- Hero title: 11-second typing reveal with steps and blinking caret
- Float pills: continuous 5-second vertical float
- Menu/product hover: underline, card press, arrow and favorite-heart transitions
- Menu page: 700 ms curtain reveal, 1.4-second roll, 1.6-second progress, 450 ms home fade
- Menu side drawer: 350 ms translateX
- Menu highlight: 1.2-second ring
- Customer home: 300-700 ms carousel and tabs
- Catering: ripple and spinner
- Table reservation: card-enter, ripple and spinner
- Pickup: dialog-in, sheet-up, curtain-in and confetti
- Reservation status: bouncing dots, stepper progress, result enter, status ring/pulse, and bespoke home ripple/wipe/arrow exit

### Staff app

- Sidebar profile: 340 ms enter
- Sidebar hover, route icon, profile and compact reveal transitions: 150-500 ms
- Sidebar icon-specific bob, wiggle, tilt, pop, rotate and bar-grow animations
- Logout: 800 ms wipe, progress, roll, badge, dots, confetti and 500 ms fade/transform
- Login: extensive 14-24 second ambient/typing animations, card enters, authentication success and confetti
- POS: modal 200/260 ms fades, slide-forward/back 240 ms, shine, ripple and success check
- POS empty cart: continuous 3.2-second float
- Reservations: calendar-cell pop and 1.8-second pulse
- Inventory: shimmer, waste spinner, success pop and feedback enter
- Dashboard: dialog 200/260 ms enters, spin and pulse/skeleton classes
- Toast: 180 ms enter
- Shared drawer: 280 ms enter
- Reduced-motion rules exist in several, but not all, files and vary in scope and implementation.

## Screenshot findings

Representative files:

- [Customer home](../../frontend/test-results/design-audit/customer-home--desktop.jpg)
- [Customer menu](../../frontend/test-results/design-audit/customer-menu--desktop.jpg)
- [Customer reservation status](../../frontend/test-results/design-audit/customer-reservation-status--desktop.jpg)
- [POS](../../frontend/test-results/design-audit/staff-pos--desktop.jpg)
- [POS phone](../../frontend/test-results/design-audit/staff-pos--phone.jpg)
- [Inventory](../../frontend/test-results/design-audit/staff-inventory-materials--desktop.jpg)
- [Inventory tablet](../../frontend/test-results/design-audit/staff-inventory-materials--tablet-768.jpg)
- [Reservations](../../frontend/test-results/design-audit/staff-reservations-pickup--desktop.jpg)
- [Settings](../../frontend/test-results/design-audit/staff-settings-users--desktop.jpg)
- [Settings printing phone](../../frontend/test-results/design-audit/staff-settings-printing--phone.jpg)

## Audit inconsistencies

### 1. Brand red is fragmented

The system uses at least ten red values. Staff POS, sidebar, inventory, settings, admin dashboard and reservation status all have independent red tokens.

**Impact:** selected states, borders, hover states and status colors do not look from one system.

### 2. Staff density is inconsistent

Inventory, reservations and POS are dense and usable. Settings has a large banner and loose card spacing. Dashboard modules use separate shadow/radius/heading scales.

**Impact:** the staff interface feels like several apps rather than one operating console.

### 3. Typography is split across too many families

Syne is used as a customer display face, Zen Kaku as customer body, and staff switches among Figtree/Inter/Segoe UI. Reservation status adds Fraunces, while catering and pickup add Manrope.

**Impact:** no consistent hierarchy and especially inconsistent numerals, labels and long-form text.

### 4. Radius and shadow values drift

Cards appear as 8 px, 12 px, 16 px, 18 px, 20 px, 24 px and 28 px without a clear rule. Shadows range from small utility shadows to large soft customer cards and heavy login effects.

**Impact:** hierarchy is ambiguous and components do not feel composable.

### 5. Tablet layouts are not uniform

The 768 px inventory capture keeps the red rail but wraps tools into rows. POS at 390 px becomes one menu column with a large cart. At 1024 px staff screens have sufficient space but retain desktop-only toolbar assumptions.

**Impact:** controls, tables and filter bars wrap inconsistently.

### 6. Touch targets drift below 40 px

Several staff compact buttons are 33 px or less, and customer category chips can be 34-36 px on mobile. Shared `Button sm` is 32 px.

**Impact:** touch ergonomics are weak on tablets and low-end phones.

### 7. Shared button primitives are too limited

Only default, outline, ghost and danger variants exist. High-emphasis red, neutral, destructive, loading and icon-only states are implemented with independent CSS.

**Impact:** new screens and existing dialogs cannot reliably share behavior.

### 8. Inputs vary by page

Customer and staff inputs use different heights, radii, focus rings, background colors and placeholder tones. Native select and searchable select have separate visual rules.

**Impact:** forms feel disconnected and keyboard/focus behavior is visually inconsistent.

### 9. Tables are desktop-first

The shared table primitive is conventional, but staff inventory and history create custom layouts with overflow and wrapped cells.

**Impact:** 768 px and 390 px need explicit responsive list/card specifications rather than ad hoc hiding.

### 10. Dialog and drawer motion is not uniform

Admin dialogs use 260 ms rise/fade, POS dialogs use 200/260 ms fades, shared drawers use 280 ms right-to-left, and pickup/reservation dialogs use bespoke springs and ripples.

**Impact:** navigation and overlays do not communicate one spatial model.

### 11. Page navigation is partly continuous, partly bespoke

Customer home uses an explicit state-based fade from menu, menu uses a curtain, reservation status uses ripple/wipe/arrow, and forward routes usually remount without animation.

**Impact:** browser Back does not have a predictable counterpart to Forward.

### 12. Motion values and rules are fragmented

Durations range from 120 ms to 700 ms and from 850 ms spinners to 24-second login sequences. Easing is repeated but named inconsistently.

**Impact:** cards, dialogs, lists and status feedback do not feel coordinated.

### 13. Skeleton and loading states are inconsistent

Dashboards use Tailwind pulse blocks; inventory and reservations use custom empty/error panels; POS has its own cart empties; some pages leave blank sections while queries load.

**Impact:** perceived performance and error recovery differ by area.

### 14. Empty-state art is also fragmented

Inventory uses a simple centered warning; POS uses a large floating roll illustration; reservation status uses line art and copy; dashboard modules use text and retry buttons.

**Impact:** empty states have inconsistent hierarchy and tone.

### 15. Status chips and badges use unrelated styles

Status treatment differs among tables, reservation rows, inventory stock pills, dashboard notifications and customer pickup status.

**Impact:** urgent, success, warning and neutral meanings are not rapidly learnable.

### 16. Wave patterns are decorative but not systematic

Sidebar, settings, dashboard and headers each define wave-like backgrounds separately.

**Impact:** the visual motif is recognizable but overused or duplicated in inconsistent scales.

## Ranked biggest problems

1. Establish one tokenized brand palette and semantic state colors.
2. Define one staff information density and tablet layout system.
3. Unify typography and numeral treatment.
4. Replace ad hoc touch sizes with 44 px tablet targets and 40 px phone minimums.
5. Standardize dialog, drawer, tab, input and table behavior.
6. Replace bespoke page navigation with a shared forward/back motion system.
7. Standardize loading, empty, error and toast patterns.
8. Define one elevation and radius scale.
9. Preserve and tastefully reduce the seigaiha motif.
10. Consolidate mobile overflow patterns for POS, inventory and reservation controls.

## Quick wins

- Map existing red values to one `brand-red` with one hover and one pressed state.
- Add a focus ring token and apply it to every interactive primitive.
- Set all tablet and mobile primary controls to at least 44 px.
- Make shared `Button md`, shared `Select`, searchable option rows and shared tabs use 44 px on touch widths.
- Replace `h-8` shared-button small variants with 40 px on phone/tablet unless compact inside dense desktop-only tables.
- Standardize primary/secondary/destructive button hierarchy.
- Add shared table-to-list responsive behavior.
- Replace the menu-only and reservation-only exit effects with a shared page enter/exit pair.
- Reduce infinite hero, float and typing animations or stop them under reduced motion.
- Move the wave pattern to a small set of header/sidebar tokens instead of separate inline patterns.
- Standardize success, warning, danger, info and neutral badge surfaces.
