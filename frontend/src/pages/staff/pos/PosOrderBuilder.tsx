import { ArrowRight, CalendarDays, Check, LoaderCircle, Minus, PackageCheck, Plus, Printer, Search, ShoppingBag, Trash2, Utensils, UserRound } from "lucide-react";
import type { DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../../components/ui/card";
import { resolveImageUrl } from "../../../lib/api";
import { formatManilaDateTime } from "../../../lib/dateTime";
import { shortRef } from "../../../lib/display";
import type { CartItem, PosCartKey, PosProduct } from "./store";
import { blurPosInputOnEnter } from "./posInputKeyboard";
import CompactGuestPicker from "./CompactGuestPicker";
import "./PosPage.css";

type CustomerType = "new_customer" | "existing_table" | "pickup_customer";
type ServiceType = "dine_in" | "takeout";
type CustomerPath = "dine_in_walk_in" | "reservation" | "takeout_walk_in" | "pickup" | "existing_table";
type OrderStage = "order" | "table" | "print";

type Props = {
  customerType: CustomerType;
  customerPath: CustomerPath;
  orderStage: OrderStage;
  onDineInWalkIn: () => void;
  onReservation: () => void;
  onTakeoutWalkIn: () => void;
  onPickup: () => void;
  onExistingTable: () => void;
  workspaceHeader?: ReactNode;
  selectionContent?: ReactNode;
  actionInSelectionView?: boolean;
  cartSelectionStatus?: ReactNode;
  takeoutLocked?: boolean;
  selectionSummary?: string | null;
  onOpenTableSession?: () => void;
  currentOrderPath?: string[];
  onClearCurrentOrder?: () => void;
  customerService: ServiceType;
  cartKey: PosCartKey;
  orderType: "ala_carte" | "unlimited";
  onOrderTypeChange: (orderType: "ala_carte" | "unlimited") => void;
  headcount: number;
  onHeadcountChange: (headcount: number) => void;
  unlimitedPricePerPerson: number | null;
  activeUnlimitedPaxCount?: number | null;
  activeUnlimitedPricePerPerson?: number | null;
  pendingUnlimitedRoundId?: string | null;
  pendingUnlimitedRoundGuestCount?: number;
  pendingUnlimitedRoundGuestUpdatePending?: boolean;
  onPendingUnlimitedRoundGuestCountChange?: (guestCount: number) => void;
  unlimitedMenuScope: string | null;
  existingTableOrders?: Array<{
    id: string;
    order_number?: string;
    status: string;
    items: Array<{
      id: string;
      name_snapshot: string;
      quantity: number;
      unit_price: number | string;
      total_price: number | string;
    }>;
  }>;
  products: PosProduct[];
  productsLoading: boolean;
  productsError: boolean;
  items: CartItem[];
  pickupOrder?: {
    order_number: string;
    customer_name: string;
    status: "preparing" | "ready" | "completed";
    pickup_time: string | null;
    total: number;
    items: Array<{ name: string; quantity: number; total_price: number }>;
  } | null;
  onAddItem: (product: PosProduct, diningOrderType?: CartItem["diningOrderType"]) => void;
  onRemoveItem: (productId: string, diningOrderType?: CartItem["diningOrderType"]) => void;
  onDecrementItem: (productId: string, diningOrderType?: CartItem["diningOrderType"]) => void;
  customerName: string;
  customerNameInvalid?: boolean;
  onCustomerNameChange: (name: string) => void;
  lastCommittedOrderNumber?: string | null;
  onReprintLastOrder?: () => void;
  actionLabel: string;
  actionDisabled: boolean;
  actionPending?: boolean;
  actionSucceeded?: boolean;
  onAction: () => void;
};

type ProductDrag = {
  product: PosProduct;
  diningOrderType?: CartItem["diningOrderType"];
  source: "mouse" | "touch";
  x: number;
  y: number;
};

type TouchPointerSession = {
  pointerId: number;
  product: PosProduct;
  diningOrderType?: CartItem["diningOrderType"];
  x: number;
  y: number;
  timer: number;
  started: boolean;
};

const POS_CATEGORY_ORDER = [
  "Classic Roll",
  "Gyozai",
  "Special Roll",
  "Fried Roll",
  "Futo Maki",
  "Hoso Maki",
  "Beverage"
] as const;

function normalizeCategoryName(category: string) {
  return category.trim().replace(/\s+/g, " ").toLowerCase();
}

function cleanCategoryName(category: string) {
  return category.trim().replace(/\s+/g, " ");
}

const posCategoryPriority = new Map(
  POS_CATEGORY_ORDER.map((category, index) => [normalizeCategoryName(category), index])
);
const posCategoryLabels = new Map(
  POS_CATEGORY_ORDER.map((category) => [normalizeCategoryName(category), category])
);
const beverageCategoryKey = normalizeCategoryName("Beverage");

function comparePosCategories(left: string, right: string) {
  const leftKey = normalizeCategoryName(left);
  const rightKey = normalizeCategoryName(right);
  const leftIsBeverage = leftKey === beverageCategoryKey;
  const rightIsBeverage = rightKey === beverageCategoryKey;
  if (leftIsBeverage !== rightIsBeverage) return leftIsBeverage ? 1 : -1;

  const leftPriority = posCategoryPriority.get(leftKey);
  const rightPriority = posCategoryPriority.get(rightKey);
  if (leftPriority !== undefined || rightPriority !== undefined) {
    return (leftPriority ?? Number.POSITIVE_INFINITY) - (rightPriority ?? Number.POSITIVE_INFINITY);
  }
  return leftKey.localeCompare(rightKey, undefined, { sensitivity: "base" });
}

function money(value: number) {
  return `PHP ${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function amount(value: number) {
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function getCartPrice(item: CartItem, cartKey: PosCartKey) {
  if (cartKey !== "takeout" && item.diningOrderType === "unlimited") return 0;
  return Number(item.product.price);
}

function canAddToCart(product: PosProduct, cartKey: PosCartKey) {
  if (product.is_available === false) return false;
  if (cartKey === "takeout") return true;
  return Boolean(
    product.cart_compatibility?.a_la_carte.allowed
    || product.cart_compatibility?.unlimited.allowed
  );
}

function getAddedItemOrderType(product: PosProduct, orderType: Props["orderType"], cartKey: PosCartKey) {
  if (cartKey === "takeout") return undefined;
  const aLaCarte = product.cart_compatibility?.a_la_carte;
  const unlimited = product.cart_compatibility?.unlimited;
  const unlimitedIsIncluded = unlimited?.allowed
    && (unlimited.classification === "included_in_unlimited" || unlimited.classification === "unlimited_only");
  if (orderType === "unlimited" && unlimitedIsIncluded) return "unlimited";
  if (aLaCarte?.allowed) return "ala_carte";
  if (unlimited?.allowed) return "unlimited";
  return undefined;
}

export default function PosOrderBuilder({
  customerType,
  customerPath,
  orderStage,
  onDineInWalkIn,
  onReservation,
  onTakeoutWalkIn,
  onPickup,
  onExistingTable,
  workspaceHeader,
  selectionContent,
  actionInSelectionView = false,
  cartSelectionStatus,
  selectionSummary = null,
  onOpenTableSession,
  currentOrderPath = [],
  onClearCurrentOrder,
  customerService,
  cartKey,
  orderType,
  onOrderTypeChange,
  headcount,
  onHeadcountChange,
  unlimitedPricePerPerson,
  activeUnlimitedPaxCount = null,
  activeUnlimitedPricePerPerson = null,
  pendingUnlimitedRoundId = null,
  pendingUnlimitedRoundGuestCount = 0,
  pendingUnlimitedRoundGuestUpdatePending = false,
  onPendingUnlimitedRoundGuestCountChange,
  unlimitedMenuScope,
  existingTableOrders = [],
  products,
  productsLoading,
  productsError,
  items,
  pickupOrder = null,
  onAddItem,
  onDecrementItem,
  customerName,
  customerNameInvalid = false,
  onCustomerNameChange,
  lastCommittedOrderNumber = null,
  onReprintLastOrder,
  actionLabel,
  actionDisabled,
  actionPending = false,
  actionSucceeded = false,
  takeoutLocked = false,
  onAction
}: Props) {
  const [menuSearch, setMenuSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [showAllUnlimitedMenuItems, setShowAllUnlimitedMenuItems] = useState(false);
  const [showAdditionalGuestPicker, setShowAdditionalGuestPicker] = useState(false);
  const [showActionSuccess, setShowActionSuccess] = useState(false);
  const [productDrag, setProductDrag] = useState<ProductDrag | null>(null);
  const [cartDropActive, setCartDropActive] = useState(false);
  const [touchPointerId, setTouchPointerId] = useState<number | null>(null);
  const touchPointerRef = useRef<TouchPointerSession | null>(null);
  const suppressCardClickRef = useRef(false);
  const addProductRef = useRef<(product: PosProduct, diningOrderType?: CartItem["diningOrderType"]) => void>(() => {});
  const normalizedSearch = menuSearch.trim().toLocaleLowerCase();
  const selectedCategoryKey = normalizeCategoryName(selectedCategory);
  const menuProducts = useMemo(
    () => cartKey !== "takeout" && orderType === "unlimited" && !showAllUnlimitedMenuItems
      ? products.filter((product) => {
        const classification = product.cart_compatibility?.unlimited.classification;
        return product.cart_compatibility?.unlimited.allowed
          && (classification === "included_in_unlimited" || classification === "unlimited_only");
      })
      : products,
    [cartKey, orderType, products, showAllUnlimitedMenuItems]
  );
  const categories = useMemo(() => {
    const counts = new Map<string, { name: string; count: number }>();
    menuProducts.filter((product) => canAddToCart(product, cartKey)).forEach((product) => {
      const key = normalizeCategoryName(product.category);
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, {
          name: posCategoryLabels.get(key) ?? cleanCategoryName(product.category),
          count: 1
        });
      }
    });
    return [
      { name: "All", count: [...counts.values()].reduce((total, category) => total + category.count, 0) },
      ...[...counts.values()].sort((left, right) => comparePosCategories(left.name, right.name))
    ];
  }, [cartKey, menuProducts]);
  const visibleProducts = menuProducts.filter((product) =>
    canAddToCart(product, cartKey)
    && (selectedCategoryKey === "all" || normalizeCategoryName(product.category) === selectedCategoryKey)
    && (!normalizedSearch
      || product.name.toLocaleLowerCase().includes(normalizedSearch)
      || product.category.toLocaleLowerCase().includes(normalizedSearch))
  ).sort((left, right) =>
    left.category.localeCompare(right.category, undefined, { sensitivity: "base" })
      || left.name.localeCompare(right.name, undefined, { sensitivity: "base" })
  );
  const isPickup = customerType === "pickup_customer";
  const isDineIn = cartKey !== "takeout";
  const isSelectingExistingTable = customerType === "existing_table" && !selectionSummary;
  const itemSubtotal = items.reduce((sum, item) => sum + getCartPrice(item, cartKey) * item.quantity, 0);
  const existingTableSubtotal = existingTableOrders
    .filter((order) => order.status === "committed" || order.status === "released")
    .flatMap((order) => order.items)
    .reduce((sum, item) => sum + Number(item.total_price), 0);
  const hasUnlimitedItems = items.some((item) => item.diningOrderType === "unlimited");
  const packagePaxCount = activeUnlimitedPaxCount ?? headcount;
  const packagePricePerPerson = activeUnlimitedPricePerPerson ?? unlimitedPricePerPerson;
  const unlimitedPackageEstimate = isDineIn && packagePricePerPerson !== null
    ? Number(packagePricePerPerson) * packagePaxCount
    : null;
  const subtotal = isPickup
    ? pickupOrder?.total ?? 0
    : customerType === "existing_table" && items.length === 0
      ? existingTableSubtotal
      : itemSubtotal;
  const total = subtotal + (hasUnlimitedItems ? unlimitedPackageEstimate ?? 0 : 0);
  const cartCount = isPickup && pickupOrder
    ? pickupOrder.items.reduce((count, item) => count + item.quantity, 0)
    : items.reduce((count, item) => count + item.quantity, 0);
  const selectedTableLabel = selectionSummary?.match(/(Tables? .+?) selected$/)?.[1] ?? null;
  const orderPathLabel = isPickup
    ? "Pickup"
    : customerType === "existing_table"
      ? "Existing"
      : customerPath === "reservation"
        ? "Reservation"
        : customerService === "takeout"
          ? "Takeout"
          : "Dine-in walk-in";
  const compactOrderContext = [
    selectedTableLabel,
    orderPathLabel,
    isDineIn ? orderType === "unlimited" ? "Unli" : "A la carte" : null
  ].filter((part): part is string => Boolean(part)).join(" · ");

  useEffect(() => {
    if (!actionSucceeded) {
      setShowActionSuccess(false);
      return;
    }
    setShowActionSuccess(true);
    const timer = window.setTimeout(() => setShowActionSuccess(false), 650);
    return () => window.clearTimeout(timer);
  }, [actionSucceeded]);

  useEffect(() => {
    setShowAllUnlimitedMenuItems(false);
    setSelectedCategory("All");
  }, [orderType, unlimitedMenuScope]);

  useEffect(() => {
    setShowAdditionalGuestPicker(false);
  }, [pendingUnlimitedRoundId]);

  function addProduct(product: PosProduct, diningOrderType?: CartItem["diningOrderType"]) {
    onAddItem(product, diningOrderType);
  }

  addProductRef.current = addProduct;

  function getProductDragPrice(product: PosProduct, diningOrderType?: CartItem["diningOrderType"]) {
    return isDineIn && diningOrderType === "unlimited"
      ? "Included"
      : money(Number(product.price));
  }

  function createNativeDragPreview(product: PosProduct, diningOrderType?: CartItem["diningOrderType"]) {
    const preview = document.createElement("div");
    preview.className = "pos-product-drag-preview pos-product-drag-preview-native";
    const name = document.createElement("span");
    name.textContent = product.name;
    const price = document.createElement("span");
    price.textContent = getProductDragPrice(product, diningOrderType);
    preview.append(name, price);
    document.body.appendChild(preview);
    return preview;
  }

  function handleProductDragStart(
    event: ReactDragEvent<HTMLButtonElement>,
    product: PosProduct,
    diningOrderType?: CartItem["diningOrderType"]
  ) {
    if (touchPointerRef.current) {
      event.preventDefault();
      return;
    }

    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("text/plain", product.id);
    const preview = createNativeDragPreview(product, diningOrderType);
    event.dataTransfer.setDragImage(preview, 14, 14);
    window.setTimeout(() => preview.remove(), 0);
    setProductDrag({ product, diningOrderType, source: "mouse", x: event.clientX, y: event.clientY });
  }

  function handleProductPointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    product: PosProduct,
    diningOrderType?: CartItem["diningOrderType"]
  ) {
    if (event.pointerType !== "touch" || !event.isPrimary || touchPointerRef.current) return;
    const session: TouchPointerSession = {
      pointerId: event.pointerId,
      product,
      diningOrderType,
      x: event.clientX,
      y: event.clientY,
      timer: 0,
      started: false
    };
    session.timer = window.setTimeout(() => {
      if (touchPointerRef.current !== session) return;
      session.started = true;
      setProductDrag({
        product,
        diningOrderType,
        source: "touch",
        x: session.x,
        y: session.y
      });
    }, 200);
    touchPointerRef.current = session;
    setTouchPointerId(event.pointerId);
  }

  function autoScrollCartAtEdge(clientY: number) {
    const workspace = document.querySelector<HTMLElement>(".pos-order-workspace");
    const workspaceOverflowY = workspace ? getComputedStyle(workspace).overflowY : "visible";
    if (workspaceOverflowY === "auto" || workspaceOverflowY === "scroll") return;

    const cart = document.querySelector<HTMLElement>('[data-testid="pos-cart-panel"]');
    if (!cart) return;
    const cartBounds = cart.getBoundingClientRect();
    const edgeSize = 56;
    if (clientY > window.innerHeight - edgeSize && cartBounds.bottom > window.innerHeight) {
      window.scrollBy({ top: 24 });
    } else if (clientY < edgeSize && cartBounds.top < 0) {
      window.scrollBy({ top: -24 });
    }
  }

  function handleProductDrag(event: ReactDragEvent<HTMLButtonElement>) {
    if (productDrag?.source !== "mouse") return;
    autoScrollCartAtEdge(event.clientY);
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const overCart = Boolean(target?.closest('[data-testid="pos-cart-panel"]'));
    setCartDropActive(overCart);
    setProductDrag((current) => current?.source === "mouse"
      ? { ...current, x: event.clientX, y: event.clientY }
      : current);
  }

  function handleProductDragEnd() {
    setProductDrag(null);
    setCartDropActive(false);
  }

  function handleCartDragOver(event: ReactDragEvent<HTMLElement>) {
    if (productDrag?.source !== "mouse") return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setCartDropActive(true);
    autoScrollCartAtEdge(event.clientY);
  }

  function handleCartDragLeave(event: ReactDragEvent<HTMLElement>) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    setCartDropActive(false);
  }

  function handleCartDrop(event: ReactDragEvent<HTMLElement>) {
    event.preventDefault();
    if (productDrag?.source !== "mouse") return;
    addProduct(productDrag.product, productDrag.diningOrderType);
    setProductDrag(null);
    setCartDropActive(false);
  }

  useEffect(() => {
    if (touchPointerId === null) return;

    const clearTouchSession = (event: PointerEvent, drop: boolean) => {
      const session = touchPointerRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      window.clearTimeout(session.timer);
      if (session.started && drop) {
        const target = document.elementFromPoint(event.clientX, event.clientY);
        if (target?.closest('[data-testid="pos-cart-panel"]')) {
          addProductRef.current(session.product, session.diningOrderType);
        }
        suppressCardClickRef.current = true;
        window.setTimeout(() => {
          suppressCardClickRef.current = false;
        }, 0);
      }
      touchPointerRef.current = null;
      setTouchPointerId(null);
      setProductDrag(null);
      setCartDropActive(false);
    };

    const onPointerMove = (event: PointerEvent) => {
      const session = touchPointerRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      session.x = event.clientX;
      session.y = event.clientY;
      if (!session.started) return;
      autoScrollCartAtEdge(event.clientY);
      const target = document.elementFromPoint(event.clientX, event.clientY);
      const overCart = Boolean(target?.closest('[data-testid="pos-cart-panel"]'));
      setCartDropActive(overCart);
      setProductDrag({
        product: session.product,
        diningOrderType: session.diningOrderType,
        source: "touch",
        x: event.clientX,
        y: event.clientY
      });
    };
    const onPointerUp = (event: PointerEvent) => clearTouchSession(event, true);
    const onPointerCancel = (event: PointerEvent) => clearTouchSession(event, false);
    const onTouchMove = (event: TouchEvent) => {
      if (touchPointerRef.current?.started) event.preventDefault();
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      document.removeEventListener("touchmove", onTouchMove);
    };
  }, [touchPointerId]);

  function scrollMenuGridBelowHeader(trigger: HTMLElement) {
    const menuCard = trigger.closest<HTMLElement>(".pos-menu-card");
    const menuHeader = menuCard?.querySelector<HTMLElement>(".pos-menu-header");
    const menuGrid = menuCard?.querySelector<HTMLElement>(".pos-menu-grid");
    const workspace = menuCard?.closest<HTMLElement>(".pos-order-workspace");
    if (!menuHeader || !menuGrid || !workspace) return;

    window.requestAnimationFrame(() => {
      const workspaceOverflowY = getComputedStyle(workspace).overflowY;
      const workspaceScrolls = workspaceOverflowY === "auto" || workspaceOverflowY === "scroll";
      const scrollportTop = workspaceScrolls
        ? workspace.getBoundingClientRect().top + workspace.clientTop
        : 0;
      const scrollOffset = menuGrid.getBoundingClientRect().top
        - scrollportTop
        - menuHeader.getBoundingClientRect().height;
      if (Math.abs(scrollOffset) < 1) return;

      if (workspaceScrolls) {
        workspace.scrollBy({ top: scrollOffset, behavior: "smooth" });
      } else {
        window.scrollBy({ top: scrollOffset, behavior: "smooth" });
      }
    });
  }

  return (
    <section
      className={`pos-order-builder grid gap-4${isSelectingExistingTable ? " is-existing-table-selection xl:grid-cols-1" : " xl:grid-cols-[minmax(0,1fr)_minmax(18rem,0.34fr)]"}`}
      aria-label="POS order builder"
    >
      <div className="pos-order-workspace min-w-0 space-y-4">
        {workspaceHeader}
        <section aria-label="Customer type" className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="pos-customer-paths" role="group" aria-label="Choose order path">
            {([
              ["dine_in_walk_in", "Dine-in walk-in", onDineInWalkIn, Utensils],
              ["reservation", "Reservation", onReservation, CalendarDays],
              ["takeout_walk_in", "Takeout", onTakeoutWalkIn, ShoppingBag],
              ["pickup", "Pickup", onPickup, PackageCheck],
              ["existing_table", "Existing table", onExistingTable, UserRound]
            ] as const).map(([path, label, onSelect, Icon]) => (
              <button
                key={path}
                type="button"
                className={`pos-customer-path${customerPath === path ? " is-active" : ""}`}
                aria-pressed={customerPath === path}
                disabled={takeoutLocked && path !== "takeout_walk_in"}
                onClick={onSelect}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
          {currentOrderPath.length > 0 && (
            <div role="region" aria-label="Current order" className="pos-current-path mt-3 flex flex-wrap items-center justify-between gap-3 px-1 py-1">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-medium text-slate-500">Order path</span>
                {currentOrderPath.map((part, index) => (
                  <span key={`${part}-${index}`} className="inline-flex items-center gap-1.5">
                    {index > 0 && <span aria-hidden="true" className="text-slate-400">/</span>}
                    <span className="text-xs font-semibold text-slate-700">{part}</span>
                  </span>
                ))}
              </div>
              <Button type="button" size="sm" variant="outline" disabled={takeoutLocked} onClick={onClearCurrentOrder}>Clear order</Button>
            </div>
          )}
        </section>

        {isDineIn && (
          <nav className="pos-order-stage" aria-label="Order progress">
            {(["order", "table", "print"] as const).map((stage) => (
              <span key={stage} className={orderStage === stage ? "is-current" : ""} aria-current={orderStage === stage ? "step" : undefined}>
                {stage === "order" ? "Order" : stage === "table" ? "Table" : "Print"}
              </span>
            ))}
          </nav>
        )}

        {selectionContent ?? <Card className="pos-menu-card min-w-0">
          <CardHeader className="pos-menu-header gap-3">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="pos-menu-title-tools">
                <CardTitle>Menu</CardTitle>
                {isDineIn && orderType === "unlimited" && (
                  <div className="pos-unlimited-menu-toggle" role="group" aria-label="Filter menu for Unlimited">
                    <button
                      type="button"
                      className={`pos-unlimited-menu-filter${showAllUnlimitedMenuItems ? " is-selected" : ""}`}
                      aria-pressed={showAllUnlimitedMenuItems}
                      onClick={(event) => {
                        setShowAllUnlimitedMenuItems(true);
                        setSelectedCategory("All");
                        scrollMenuGridBelowHeader(event.currentTarget);
                      }}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className={`pos-unlimited-menu-filter${!showAllUnlimitedMenuItems ? " is-selected" : ""}`}
                      aria-pressed={!showAllUnlimitedMenuItems}
                      onClick={(event) => {
                        setShowAllUnlimitedMenuItems(false);
                        setSelectedCategory("All");
                        scrollMenuGridBelowHeader(event.currentTarget);
                      }}
                    >
                      Unli included
                    </button>
                  </div>
                )}
              </div>
              <div className="pos-menu-tools">
                <label className="relative block w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="Search menu products"
                    inputMode="search"
                    enterKeyHint="search"
                    placeholder="Search menu..."
                    value={menuSearch}
                    onChange={(event) => setMenuSearch(event.target.value)}
                    onKeyDown={blurPosInputOnEnter}
                    className="h-11 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-red-700 focus:ring-2 focus:ring-red-100"
                  />
                </label>
              </div>
            </div>
            <div className="pos-category-filters" role="group" aria-label="Filter menu by category">
              {categories.map(({ name, count }) => (
                <button
                  type="button"
                  key={name}
                  className={`pos-category-chip${selectedCategoryKey === normalizeCategoryName(name) ? " is-active" : ""}`}
                  aria-pressed={selectedCategoryKey === normalizeCategoryName(name)}
                  onClick={(event) => {
                    setSelectedCategory(name);
                    scrollMenuGridBelowHeader(event.currentTarget);
                  }}
                >
                  {name}<span>{count}</span>
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {productsLoading && <p className="text-sm text-slate-500">Loading products...</p>}
            {productsError && <p role="alert" className="text-sm text-red-700">Unable to load products.</p>}
            {!productsLoading && !productsError && visibleProducts.length === 0 && (
              <p className="text-sm text-slate-500">
                {normalizedSearch
                  ? `No menu products match "${menuSearch.trim()}".`
                  : selectedCategory !== "All"
                    ? `No products are available in ${selectedCategory}.`
                    : "No products are currently available."}
              </p>
            )}
            <div className="pos-menu-grid grid gap-3">
              {visibleProducts.map((product) => {
                const cartQuantity = items.filter((item) => item.product.id === product.id).reduce((sum, item) => sum + item.quantity, 0);
                const availableStock = product.available_stock == null ? null : Math.floor(product.available_stock);
                const isSoldOut = availableStock === 0;
                const disabled = takeoutLocked || isPickup || product.is_available === false || isSoldOut
                  || (availableStock !== null && cartQuantity >= availableStock);
                const addedItemOrderType = getAddedItemOrderType(product, orderType, cartKey);
                const useUnlimitedPrice = isDineIn && addedItemOrderType === "unlimited";
                const price = useUnlimitedPrice ? 0 : Number(product.price);
                const imageUrl = resolveImageUrl(product.image_url);

                return (
                  <button
                    key={product.id}
                    className={`pos-menu-item${disabled ? " is-unavailable" : ""}`}
                    disabled={disabled}
                    draggable={!disabled}
                    onDragStart={(event) => handleProductDragStart(event, product, addedItemOrderType)}
                    onDrag={(event) => handleProductDrag(event)}
                    onDragEnd={handleProductDragEnd}
                    onPointerDown={(event) => handleProductPointerDown(event, product, addedItemOrderType)}
                    type="button"
                    onClick={() => {
                      if (suppressCardClickRef.current) {
                        suppressCardClickRef.current = false;
                        return;
                      }
                      addProduct(product, addedItemOrderType);
                    }}
                  >
                    <span className="pos-menu-image" aria-hidden="true">
                      {imageUrl ? (
                        <img
                          src={imageUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          onError={(event) => {
                            event.currentTarget.hidden = true;
                          }}
                        />
                      ) : null}
                      {(isSoldOut || product.is_available === false) && <span className="pos-sold-out-pill">Sold out</span>}
                      {cartQuantity > 0 && <span className="pos-menu-quantity">{cartQuantity}</span>}
                      {!disabled && <span className="pos-menu-add" aria-hidden="true">+</span>}
                    </span>
                    <span className="pos-menu-copy">
                      <span className="pos-menu-name">{product.name}</span>
                      <span className="pos-menu-category">{product.category}</span>
                    </span>
                    <span className="pos-menu-meta">
                      <span className="pos-menu-price">{price === 0 ? "Included" : money(price)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>}
      </div>

      {!isSelectingExistingTable && <aside
        data-testid="pos-cart-panel"
        className={`pos-order-panel min-w-0${productDrag ? " is-drop-zone" : ""}${cartDropActive ? " is-drop-target" : ""}`}
        onDragOver={handleCartDragOver}
        onDragLeave={handleCartDragLeave}
        onDrop={handleCartDrop}
      >
        {productDrag && <span className="pos-cart-drop-hint">Drop to add</span>}
        <Card className="pos-order-card flex h-full min-h-0 flex-col">
          <CardHeader className="pos-order-header">
            {selectionSummary && customerType === "existing_table" && onOpenTableSession ? (
              <button
                type="button"
                className="pos-order-type-chip pos-order-header-context"
                aria-label={`Open ${selectionSummary.replace(" selected", "")} session`}
                title={selectionSummary}
                onClick={onOpenTableSession}
              >
                {compactOrderContext}
              </button>
            ) : (
              <span className="pos-order-type-chip pos-order-header-context" title={selectionSummary ?? compactOrderContext}>
                {compactOrderContext}
              </span>
            )}
            <div className="pos-order-header-actions">
              <span
                className="pos-cart-count"
                aria-label={`${cartCount} items in order`}
              >
                {cartCount}
              </span>
              {items.length > 0 && onClearCurrentOrder && (
                <button
                  type="button"
                  className="pos-cart-clear-action"
                  aria-label="Clear order"
                  title="Clear order"
                  disabled={takeoutLocked}
                  onClick={onClearCurrentOrder}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              )}
              {lastCommittedOrderNumber && onReprintLastOrder && (
                <Button className="pos-reprint-action" size="sm" variant="ghost" aria-label="Reprint" onClick={onReprintLastOrder}>
                  <Printer aria-hidden="true" />
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="pos-order-body flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
            {isDineIn && (
              <div className="pos-cart-controls">
                <div aria-label="Order type" className="pos-order-type-toggle grid grid-cols-2 gap-2" role="group">
                  <span className={`pos-order-type-highlight${orderType === "unlimited" ? " is-unlimited" : ""}`} />
                  {([
                    ["ala_carte", "A la carte"],
                    ["unlimited", "Unlimited"]
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      aria-pressed={orderType === value}
                      className={`pos-order-type-option${orderType === value ? " is-selected" : ""}`}
                      onClick={() => onOrderTypeChange(value)}
                      type="button"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {orderType === "unlimited" && (
                  <CompactGuestPicker
                    label="Unlimited headcount"
                    value={headcount}
                    minimum={1}
                    maximum={100}
                    valueLabel="Unlimited headcount"
                    decreaseLabel="Decrease headcount"
                    increaseLabel="Increase headcount"
                    disabled={activeUnlimitedPaxCount !== null}
                    onChange={onHeadcountChange}
                  />
                )}
              </div>
            )}
            {isDineIn && orderType === "unlimited" && pendingUnlimitedRoundId && (
              <div className="pos-additional-guest-picker">
                {showAdditionalGuestPicker ? (
                  <>
                    <CompactGuestPicker
                      label="Additional guests (optional)"
                      value={pendingUnlimitedRoundGuestCount}
                      minimum={0}
                      maximum={Math.max(
                        0,
                        100 - (activeUnlimitedPaxCount ?? headcount) + pendingUnlimitedRoundGuestCount
                      )}
                      valueLabel="Additional guest count"
                      decreaseLabel="Decrease additional guests"
                      increaseLabel="Increase additional guests"
                      disabled={pendingUnlimitedRoundGuestUpdatePending}
                      onChange={(value) => onPendingUnlimitedRoundGuestCountChange?.(value)}
                    />
                    <p className="pos-additional-guest-charge">
                      {pendingUnlimitedRoundGuestCount > 0
                        ? `${pendingUnlimitedRoundGuestCount} × ${money(packagePricePerPerson ?? 0)} extra charge`
                        : "No extra charge"}
                    </p>
                  </>
                ) : (
                  <button
                    className="pos-add-guests-button"
                    type="button"
                    onClick={() => setShowAdditionalGuestPicker(true)}
                  >
                    Add guests (optional)
                  </button>
                )}
              </div>
            )}
            {customerType === "new_customer" && customerService === "takeout" && (
              <>
                <label className="pos-cart-customer">
                  <span className="sr-only">Customer name or order no. (optional)</span>
                  <UserRound aria-hidden="true" />
                  <input
                    aria-label="Customer name or order no. (optional)"
                    aria-invalid={customerNameInvalid || undefined}
                    aria-describedby={customerNameInvalid ? "takeout-order-number-hint" : undefined}
                    inputMode="text"
                    enterKeyHint="done"
                    placeholder="Customer name or order no. (optional)"
                    value={customerName}
                    readOnly={takeoutLocked}
                    onChange={(event) => onCustomerNameChange(event.target.value)}
                    onKeyDown={blurPosInputOnEnter}
                  />
                </label>
                {customerNameInvalid && (
                  <p id="takeout-order-number-hint" className="text-xs text-red-700" role="alert">
                    Order no. is 1 to 99, or type a name
                  </p>
                )}
              </>
            )}

            {isPickup ? (
              pickupOrder ? (
                <div className="pos-pickup-order grid min-h-0 flex-1 gap-2">
                  <div className="rounded-md bg-slate-50 p-3 text-sm">
                    <p className="font-semibold">{pickupOrder.customer_name}</p>
                    <p title={pickupOrder.order_number}>{shortRef(pickupOrder.order_number)} · {pickupOrder.status === "ready" ? "Ready for pickup" : "Preparing"}</p>
                    {pickupOrder.pickup_time && <p>Pickup Time: {formatManilaDateTime(pickupOrder.pickup_time, { hour: "numeric", minute: "2-digit" })}</p>}
                  </div>
                  <div className="pos-cart-lines grid gap-2 overflow-y-auto pr-1">
                    {pickupOrder.items.map((item, index) => (
                      <div key={`${pickupOrder.order_number}-${index}`} className="pos-cart-line pos-cart-readonly-line">
                        <span className="pos-cart-thumbnail" aria-hidden="true"><span className="pos-cart-placeholder" /></span>
                        <div className="pos-cart-line-copy">
                          <p className="pos-cart-line-name" title={item.name}>{item.name}</p>
                          <p className="pos-cart-line-price">{money(item.total_price / item.quantity)}</p>
                        </div>
                        <span className="pos-quantity-stepper" aria-label={`${item.quantity} items`}><span>{item.quantity}</span></span>
                        <p className="pos-cart-line-total">{item.total_price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                      </div>
                    ))}
                    <p className="text-xs text-slate-500">Pickup order items are read-only.</p>
                  </div>
                </div>
              ) : (
                <div className="pos-order-empty grid min-h-0 flex-1 place-items-center rounded-md border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">
                  Choose a pickup order to load its read-only items.
                </div>
              )
            ) : (
              <>
              <div className="pos-cart-lines grid gap-2 overflow-y-auto pr-1">
                {items.length === 0 ? (
                  customerType === "existing_table" && existingTableOrders.length > 0 ? (
                    <div className="grid gap-3" role="region" aria-label="Order status">
                      {existingTableOrders.map((order) => {
                        const orderNumber = shortRef(order.order_number ?? order.id);
                        const status = order.status
                          .split("_")
                          .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
                          .join(" ");
                        return (
                          <section key={order.id} className="rounded-md border border-slate-200 bg-white p-3">
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                              <strong className="text-slate-900">Order {orderNumber}</strong>
                              <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                                {status}
                              </span>
                            </div>
                            <div className="grid gap-2">
                              {order.items.map((item) => (
                                <div key={item.id} className="pos-cart-line pos-cart-readonly-line">
                                  <span className="pos-cart-thumbnail" aria-hidden="true">
                                    <span className="pos-cart-placeholder" />
                                  </span>
                                  <div className="pos-cart-line-copy">
                                    <p className="pos-cart-line-name" title={item.name_snapshot}>{item.name_snapshot}</p>
                                    <p className="pos-cart-line-price">{money(Number(item.unit_price))} each</p>
                                  </div>
                                  <span className="pos-quantity-stepper" aria-label={`${item.quantity} items`}>
                                    <span>{item.quantity}</span>
                                  </span>
                                  <p className="pos-cart-line-total">
                                    {Number(item.total_price).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </section>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="pos-cart-empty grid justify-items-center gap-2 rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                      <span className="pos-empty-roll" aria-hidden="true"><span /></span>
                      <strong>Your cart is empty</strong>
                      <span>Tap + on any item to add it.</span>
                    </div>
                  )
                ) : items.map((item) => {
                  const unitPrice = getCartPrice(item, cartKey);
                  const thumbnail = resolveImageUrl(item.product.image_url);
                  return (
                    <div key={`${item.product.id}-${item.diningOrderType ?? "default"}`} className="pos-cart-line">
                      <span className="pos-cart-thumbnail" aria-hidden="true">
                        {thumbnail ? <img src={thumbnail} alt="" /> : <span className="pos-cart-placeholder" />}
                      </span>
                      <div className="pos-cart-line-copy">
                        <p className="pos-cart-line-name" title={item.product.name}>{item.product.name}</p>
                        <p className="pos-cart-line-price">
                          {item.diningOrderType === "unlimited" ? "Unlimited included" : money(unitPrice)}
                        </p>
                      </div>
                      <span className="pos-quantity-stepper">
                        <button
                          type="button"
                          aria-label={item.quantity === 1 ? `Remove ${item.product.name}` : `Decrease ${item.product.name}${item.diningOrderType ? ` ${item.diningOrderType}` : ""}`}
                          disabled={takeoutLocked}
                          onClick={() => onDecrementItem(item.product.id, item.diningOrderType)}
                        >
                          {item.quantity === 1 ? <Trash2 aria-hidden="true" /> : <Minus aria-hidden="true" />}
                        </button>
                        <span>{item.quantity}</span>
                        <button
                          type="button"
                          aria-label={`Increase ${item.product.name}${item.diningOrderType ? ` ${item.diningOrderType}` : ""}`}
                          disabled={takeoutLocked || (item.product.available_stock != null && items.filter((cartItem) => cartItem.product.id === item.product.id).reduce((sum, cartItem) => sum + cartItem.quantity, 0) >= item.product.available_stock)}
                          onClick={() => onAddItem(item.product, item.diningOrderType)}
                        >
                          <Plus aria-hidden="true" />
                        </button>
                      </span>
                      <p className="pos-cart-line-total">{(unitPrice * item.quantity).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                    </div>
                  );
                })}
              </div>
              </>
            )}

            {cartSelectionStatus}

          </CardContent>
          <div className="pos-order-footer pos-cart-totals grid gap-2 border-t border-slate-200 pt-4 text-sm">
              <div className="pos-cart-total-line flex items-center justify-between gap-4"><span>Subtotal</span><span>{amount(subtotal)}</span></div>
              {hasUnlimitedItems && unlimitedPackageEstimate !== null && (
                <div className="pos-cart-total-line flex items-center justify-between gap-4">
                  <span>Unli</span>
                  <span>{amount(unlimitedPackageEstimate)}</span>
                </div>
              )}
              <div className="pos-cart-total-line pos-cart-grand-total flex items-center justify-between gap-4"><span>Total</span><span>{money(total)}</span></div>
              {!actionInSelectionView && (
                <Button
                  className={`pos-primary-action mt-2 min-h-12${actionPending ? " is-processing" : ""}${showActionSuccess ? " is-success" : ""}`}
                  disabled={actionDisabled || actionPending}
                  onClick={onAction}
                >
                  {actionPending
                    ? <><LoaderCircle className="pos-action-spinner" aria-hidden="true" />Processing…</>
                    : showActionSuccess
                      ? <><Check aria-hidden="true" />Done</>
                      : <>{actionLabel}<ArrowRight aria-hidden="true" /></>}
                </Button>
              )}
          </div>
        </Card>
      </aside>}
      {productDrag?.source === "touch" && (
        <div
          className="pos-product-drag-preview pos-product-drag-preview-touch"
          style={{ left: productDrag.x + 14, top: productDrag.y + 14 }}
          aria-hidden="true"
        >
          <span>{productDrag.product.name}</span>
          <span>{getProductDragPrice(productDrag.product, productDrag.diningOrderType)}</span>
        </div>
      )}
    </section>
  );
}
