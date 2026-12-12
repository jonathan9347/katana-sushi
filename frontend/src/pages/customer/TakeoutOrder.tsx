import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  UserRound,
  UtensilsCrossed,
  X
} from "lucide-react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { api, resolveImageUrl } from "../../lib/api";
import { formatTime12 } from "../../lib/dateTime";
import { humanizeEnum, shortRef } from "../../lib/display";
import { fetchReservationRules, type ReservationRulesResponse } from "../../lib/reservationRules";
import "./TakeoutOrder.css";

const PICKUP_PREP_TIME = "About 25 min";

type TakeoutProduct = {
  id: string;
  name: string;
  category: string;
  price: number;
  description?: string | null;
  image_url?: string | null;
  available_stock: number;
  is_available: boolean;
};

type TakeoutOrderSummary = {
  order_number: string;
  status: string;
  payment_plan: "pay_now" | "pay_at_pickup";
  payment_status: string;
  ready_at?: string | null;
  pickup_time?: string | null;
  subtotal: number;
  total: number;
  items: Array<{ name: string; quantity: number; unit_price: number; total_price: number }>;
  payment_expires_at?: string | null;
};

type CheckoutResponse = {
  order: TakeoutOrderSummary;
  payment: null;
};

type CartLine = { product: TakeoutProduct; quantity: number };

function categorySectionId(category: string) {
  return `takeout-menu-${category.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "other"}`;
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 2
  }).format(value);
}

function isValidPickupTime(value: string) {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value) && value >= "13:00" && value <= "21:00";
}

function pickupDateTime(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (name: string) => parts.find((entry) => entry.type === name)?.value ?? "";
  return new Date(`${part("year")}-${part("month")}-${part("day")}T${value}:00+08:00`).toISOString();
}

function formatPickupDate(value: string) {
  return new Intl.DateTimeFormat("en-PH", {
    weekday: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila"
  }).format(new Date(value));
}

function getErrorMessage(error: unknown) {
  if (
    typeof error === "object" &&
    error !== null &&
    "response" in error
  ) {
    const response = (error as { response?: { data?: { message?: string } } }).response;
    if (response?.data?.message) return response.data.message;
  }
  return error instanceof Error ? error.message : "Unable to complete pickup checkout.";
}

function getCheckoutKey(signature: string) {
  const storageKey = "katana:takeout-checkout";
  try {
    const saved = sessionStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved) as { signature?: unknown; key?: unknown };
      if (parsed.signature === signature && typeof parsed.key === "string") return parsed.key;
    }
  } catch {
    sessionStorage.removeItem(storageKey);
  }
  const key = window.crypto.randomUUID();
  sessionStorage.setItem(storageKey, JSON.stringify({ signature, key }));
  return key;
}

export default function TakeoutOrder() {
  const navigate = useNavigate();
  const [products, setProducts] = useState<TakeoutProduct[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [menuSearch, setMenuSearch] = useState("");
  const [contactDialogOpen, setContactDialogOpen] = useState(false);
  const [contactErrors, setContactErrors] = useState<{ name?: string; phone?: string }>({});
  const [checkoutError, setCheckoutError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [reservationRules, setReservationRules] = useState<ReservationRulesResponse | null>(null);
  const [reservationHoursError, setReservationHoursError] = useState("");
  const [pickupScrollActive, setPickupScrollActive] = useState(false);
  const [pickupTime, setPickupTime] = useState("");
  const [pickupTimeError, setPickupTimeError] = useState("");
  const [pickupTimePickerOpen, setPickupTimePickerOpen] = useState(false);
  const [successOrder, setSuccessOrder] = useState<{ order: TakeoutOrderSummary; phone: string } | null>(null);
  const [referenceCopied, setReferenceCopied] = useState(false);
  const [mobileOrderOpen, setMobileOrderOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState("All");
  const [homeCurtainActive, setHomeCurtainActive] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const successDialogRef = useRef<HTMLElement | null>(null);
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const mobileOrderBarRef = useRef<HTMLButtonElement | null>(null);
  const mobileOrderPanelRef = useRef<HTMLElement | null>(null);
  const mobileCloseButtonRef = useRef<HTMLButtonElement | null>(null);
  const contactDialogRef = useRef<HTMLElement | null>(null);
  const contactTriggerRef = useRef<HTMLElement | null>(null);
  const homeTransitionTimer = useRef<number | null>(null);
  const pickupScrollTimer = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    api.get<{ products: TakeoutProduct[] }>("/api/takeout/catalog")
      .then(({ data }) => {
        if (active) setProducts(data.products);
      })
      .catch((error: unknown) => {
        if (active) setMessage(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchReservationRules()
      .then((rules) => {
        if (active) setReservationRules(rules);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setReservationHoursError(getErrorMessage(error));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  useEffect(() => {
    if (!contactDialogOpen) return;
    const dialog = contactDialogRef.current;
    const previousOverflow = document.body.style.overflow;
    const focusable = () => dialog?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) ?? [];
    document.body.style.overflow = "hidden";
    window.requestAnimationFrame(() => focusable()[0]?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setContactDialogOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = Array.from(focusable());
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      window.requestAnimationFrame(() => contactTriggerRef.current?.focus());
    };
  }, [contactDialogOpen]);

  useEffect(() => {
    if (!successOrder) return;
    const dialog = successDialogRef.current;
    const previousOverflow = document.body.style.overflow;
    const focusable = () => dialog?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) ?? [];
    document.body.style.overflow = "hidden";
    window.requestAnimationFrame(() => successDialogRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeSuccess();
        return;
      }
      if (event.key !== "Tab") return;
      const items = Array.from(focusable());
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      window.requestAnimationFrame(() => confirmButtonRef.current?.focus());
    };
  }, [successOrder]);

  useEffect(() => {
    if (!mobileOrderOpen) return;
    const panel = mobileOrderPanelRef.current;
    const previousOverflow = document.body.style.overflow;
    const focusable = () => panel?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) ?? [];
    document.body.style.overflow = "hidden";
    window.requestAnimationFrame(() => mobileCloseButtonRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOrderOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = Array.from(focusable());
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      window.requestAnimationFrame(() => mobileOrderBarRef.current?.focus());
    };
  }, [mobileOrderOpen]);

  useEffect(() => () => {
    if (pickupScrollTimer.current !== null) {
      window.clearTimeout(pickupScrollTimer.current);
    }
    if (homeTransitionTimer.current !== null) {
      window.clearTimeout(homeTransitionTimer.current);
    }
  }, []);

  const cart = useMemo(
    () => products
      .filter((product) => (quantities[product.id] ?? 0) > 0)
      .map((product) => ({ product, quantity: quantities[product.id] ?? 0 })),
    [products, quantities]
  );
  const productGroups = useMemo(() => {
    const groups = new Map<string, TakeoutProduct[]>();
    for (const product of products) {
      const category = product.category || "Other";
      groups.set(category, [...(groups.get(category) ?? []), product]);
    }
    return Array.from(groups, ([category, groupProducts]) => ({ category, products: groupProducts }));
  }, [products]);
  const filteredProductGroups = useMemo(() => {
    const search = menuSearch.trim().toLocaleLowerCase();
    if (!search) return productGroups;
    return productGroups
      .map((group) => ({
        ...group,
        products: group.products.filter((product) =>
          `${product.name} ${product.description ?? ""} ${group.category}`.toLocaleLowerCase().includes(search)
        )
      }))
      .filter((group) => group.products.length > 0);
  }, [menuSearch, productGroups]);
  const quickPicks = useMemo(
    () => products.filter((product) => product.is_available && product.available_stock > 0).slice(0, 3),
    [products]
  );
  const availableDrink = useMemo(
    () => products.find((product) => /beverage/i.test(product.category) && product.is_available && product.available_stock > 0),
    [products]
  );
  const cartItemCount = cart.reduce((count, line) => count + line.quantity, 0);
  const total = cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
  const openingHours = reservationRules
    ? `${formatTime12(reservationRules.settings.OPENING_TIME)} – ${formatTime12(reservationRules.settings.CLOSING_TIME)}`
    : null;

  function adjustQuantity(productId: string, amount: number) {
    setQuantities((current) => {
      const product = products.find((entry) => entry.id === productId);
      const availableStock = product ? Math.max(0, Math.floor(product.available_stock)) : 0;
      const next = Math.max(0, Math.min(100, availableStock, (current[productId] ?? 0) + amount));
      return { ...current, [productId]: next };
    });
  }

  function handlePickupScroll() {
    setPickupScrollActive(true);
    if (pickupScrollTimer.current !== null) {
      window.clearTimeout(pickupScrollTimer.current);
    }
    pickupScrollTimer.current = window.setTimeout(() => {
      setPickupScrollActive(false);
      pickupScrollTimer.current = null;
    }, 700);
  }

  function openContactDialog() {
    if (cart.length === 0 || !pickupTime || submitting) return;
    contactTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setContactErrors({});
    setCheckoutError("");
    setContactDialogOpen(true);
  }

  function goHome(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    if (homeTransitionTimer.current !== null) return;
    setHomeCurtainActive(true);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    homeTransitionTimer.current = window.setTimeout(
      () => navigate("/", { state: { menuPageTransition: true } }),
      reducedMotion ? 150 : 680
    );
  }

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setContactErrors({});
    setCheckoutError("");
    if (cart.length === 0 || !pickupTime) {
      setContactDialogOpen(false);
      return;
    }
    const name = customerName.trim();
    const errors: { name?: string; phone?: string } = {};
    if (!name) errors.name = "Enter your name.";
    if (!/^09\d{9}$/.test(customerPhone)) errors.phone = "Enter a valid 11-digit mobile number starting with 09.";
    if (Object.keys(errors).length > 0) {
      setContactErrors(errors);
      return;
    }
    setSubmitting(true);
    const items = cart.map(({ product, quantity }) => ({ product_id: product.id, quantity }));
    const signature = JSON.stringify({
      customer_name: name,
      customer_phone: customerPhone,
      payment_plan: "pay_at_pickup",
      pickup_time: pickupDateTime(pickupTime),
      items
    });

    try {
      const response = await api.post<CheckoutResponse>("/api/takeout/orders", {
        customer_name: name,
        customer_phone: customerPhone,
        payment_plan: "pay_at_pickup",
        pickup_time: pickupDateTime(pickupTime),
        idempotency_key: getCheckoutKey(signature),
        items
      });
      sessionStorage.removeItem("katana:takeout-checkout");
      setContactDialogOpen(false);
      setSuccessOrder({ order: response.data.order, phone: customerPhone });
    } catch (error) {
      setCheckoutError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  function selectPickupTime(value: string) {
    if (!isValidPickupTime(value)) {
      setPickupTime("");
      setPickupTimeError("Pickup time must be between 1:00 PM and 9:00 PM.");
      return;
    }
    setPickupTime(value);
    setPickupTimeError("");
  }

  function closeSuccess() {
    setSuccessOrder(null);
  }

  async function copyReference(reference: string) {
    await navigator.clipboard.writeText(reference);
    setReferenceCopied(true);
    window.setTimeout(() => setReferenceCopied(false), 1800);
  }

  const orderPanelContent = (
    <>
      <header className="pickup-order-heading">
        <div>
          <span className="pickup-order-eyebrow"><ShoppingBag aria-hidden="true" /> Your order</span>
          <h2 id="pickup-order-title">Your pickup order</h2>
        </div>
        <span className="pickup-item-count" aria-label={`${cartItemCount} ${cartItemCount === 1 ? "item" : "items"}`}>
          {cartItemCount} {cartItemCount === 1 ? "item" : "items"}
        </span>
      </header>
      <ol className="pickup-order-steps" aria-label="Pickup order progress">
        <li className={cart.length > 0 ? "is-complete" : "is-current"} aria-current={cart.length === 0 ? "step" : undefined}>
          <span>1</span>Items
        </li>
        <li
          className={pickupTime ? "is-complete" : cart.length > 0 ? "is-current" : ""}
          aria-current={!pickupTime && cart.length > 0 ? "step" : undefined}
        >
          <span>2</span>Time
        </li>
        <li
          className={contactDialogOpen || successOrder ? "is-current" : ""}
          aria-current={contactDialogOpen || successOrder ? "step" : undefined}
        >
          <span>3</span>Details
        </li>
      </ol>
      <div
        className="pickup-order-scroll"
        data-scroll-active={pickupScrollActive}
        onScroll={handlePickupScroll}
      >
        {cart.length === 0 ? (
          <section className="pickup-empty-state">
            <span className="pickup-empty-icon"><ShoppingBag aria-hidden="true" /></span>
            <h3>Your order starts here</h3>
            <p>Pick something delicious from the menu and it will appear here.</p>
          </section>
        ) : (
          <div className="pickup-order-items" aria-label="Pickup order items">
            {cart.map(({ product, quantity }) => (
              <article key={product.id} className="pickup-order-item">
                <div className="pickup-order-item-main">
                  <p>{product.name}</p>
                  <small>{formatMoney(product.price)} each</small>
                </div>
                <div className="pickup-quantity-control" aria-label={`Quantity of ${product.name}`}>
                  <button type="button" aria-label={`Remove one ${product.name}`} onClick={() => adjustQuantity(product.id, -1)}>
                    <Minus aria-hidden="true" />
                  </button>
                  <span aria-live="polite">{quantity}</span>
                  <button
                    type="button"
                    aria-label={`Add one ${product.name}`}
                    disabled={quantity >= Math.min(100, Math.floor(product.available_stock))}
                    onClick={() => adjustQuantity(product.id, 1)}
                  >
                    <Plus aria-hidden="true" />
                  </button>
                </div>
                <strong className="pickup-order-item-total">{formatMoney(product.price * quantity)}</strong>
              </article>
            ))}
          </div>
        )}

        {cart.length > 0 && availableDrink && !cart.some(({ product }) => /beverage/i.test(product.category)) && (
          <section className="pickup-drink-suggestion" aria-label="Drink suggestion">
            <div>
              <span className="pickup-drink-icon"><Sparkles aria-hidden="true" /></span>
              <span><strong>Something to sip?</strong><small>{availableDrink.name} · {formatMoney(availableDrink.price)}</small></span>
            </div>
            <button type="button" onClick={() => adjustQuantity(availableDrink.id, 1)} aria-label={`Add ${availableDrink.name}`}>
              <Plus aria-hidden="true" />
            </button>
          </section>
        )}

        <div className="pickup-order-facts">
          <div><Clock3 aria-hidden="true" /><span><small>Prep time</small><strong>{PICKUP_PREP_TIME}</strong></span></div>
          <div><ShoppingBag aria-hidden="true" /><span><small>Payment</small><strong>Pay at counter</strong></span></div>
        </div>
        <PickupLocation openingHours={openingHours} hoursError={reservationHoursError} />
        <PickupTimeCard
          value={pickupTime}
          error={pickupTimeError}
          isOpen={pickupTimePickerOpen}
          onOpenChange={setPickupTimePickerOpen}
          onChange={selectPickupTime}
        />
        {cart.length > 0 && (
          <p className="pickup-order-note">
            No payment is needed now. Please wait for staff approval before preparation begins.
          </p>
        )}
      </div>
      <footer className="pickup-order-footer">
        <div className="pickup-subtotal"><span>Subtotal</span><strong>{formatMoney(total)}</strong></div>
        <div className="pickup-total"><span>Total to pay at counter</span><strong>{formatMoney(total)}</strong></div>
        <button
          type="button"
          className="pickup-confirm-button"
          ref={confirmButtonRef}
          disabled={submitting || cart.length === 0 || !pickupTime}
          onClick={openContactDialog}
        >
          <span>
            {cart.length === 0
              ? "Add items to start"
              : !pickupTime
                ? "Choose a pickup time"
                : "Confirm pickup order"}
          </span>
          <ArrowRight aria-hidden="true" />
        </button>
        <p>You’ll add your contact details next.</p>
        {message && <p className="pickup-inline-error" role="alert">{message}</p>}
      </footer>
    </>
  );

  return (
    <>
      <main className="pickup-page">
        <div className="pickup-content">
          <Link to="/" className="pickup-back-home" onClick={goHome}>
            <ArrowLeft aria-hidden="true" /><span>Back to home</span>
          </Link>
          <section className="pickup-intro" aria-labelledby="pickup-page-title">
            <div className="pickup-intro-copy">
              <p className="pickup-eyebrow">FRESH FROM OUR KITCHEN</p>
              <h1 id="pickup-page-title">Choose your menu<span>.</span></h1>
              <p>Thoughtful rolls, made fresh and ready for your pickup.</p>
            </div>
            <label className="pickup-search">
              <Search aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={menuSearch}
                onChange={(event) => {
                  setMenuSearch(event.target.value);
                  setActiveCategory("All");
                }}
                placeholder="Search menu items"
                aria-label="Search pickup menu items"
              />
              <kbd aria-hidden="true">⌘ K</kbd>
            </label>
          </section>

          <div className="pickup-info-chips" aria-label="Pickup information">
            <span><Clock3 aria-hidden="true" />Ready in {PICKUP_PREP_TIME.toLowerCase()}</span>
            <span><ShoppingBag aria-hidden="true" />Pay at counter</span>
            {openingHours && <span><Check aria-hidden="true" />Open today · {openingHours}</span>}
          </div>

          {quickPicks.length > 0 && !menuSearch.trim() && (
            <section className="pickup-quick-picks" aria-labelledby="pickup-quick-picks-title">
              <div className="pickup-section-heading">
                <div><span>START WITH A FAVORITE</span><h2 id="pickup-quick-picks-title">Quick picks</h2></div>
                <Sparkles aria-hidden="true" />
              </div>
              <div className="pickup-quick-pick-list">
                {quickPicks.map((product) => {
                  const image = resolveImageUrl(product.image_url);
                  return (
                    <button
                      type="button"
                      key={product.id}
                      className="pickup-quick-pick"
                      onClick={() => adjustQuantity(product.id, 1)}
                      aria-label={`Add ${product.name}, ${formatMoney(product.price)}`}
                    >
                      <span className="pickup-quick-pick-image">
                        {image
                          ? <img src={image} alt="" loading="lazy" decoding="async" />
                          : <UtensilsCrossed aria-hidden="true" />}
                        <span><Plus aria-hidden="true" /></span>
                      </span>
                      <span className="pickup-quick-pick-copy"><strong>{product.name}</strong><small>{formatMoney(product.price)}</small></span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section className="pickup-menu-section" aria-label="Choose pickup menu items">
            <div className="pickup-menu-heading">
              <div><span>MADE TO ORDER</span><h2>Explore the menu</h2></div>
              <span className="pickup-menu-count">{products.length} items</span>
            </div>
            <nav className="pickup-category-bar" aria-label="Pickup menu categories">
              <button
                type="button"
                aria-pressed={activeCategory === "All"}
                className={activeCategory === "All" ? "is-active" : ""}
                onClick={() => {
                  setActiveCategory("All");
                  document.getElementById("takeout-products-top")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              >
                All <span>{products.length}</span>
              </button>
              {filteredProductGroups.map((group) => (
                <button
                  key={group.category}
                  type="button"
                  aria-pressed={activeCategory === group.category}
                  className={activeCategory === group.category ? "is-active" : ""}
                  onClick={() => {
                    setActiveCategory(group.category);
                    document.getElementById(categorySectionId(group.category))?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                >
                  {group.category}<span>{group.products.length}</span>
                </button>
              ))}
            </nav>
            <div id="takeout-products-top" />
            {loading ? (
              <p className="pickup-notice" role="status">Loading the current menu...</p>
            ) : message && products.length === 0 ? (
              <div className="pickup-notice pickup-notice-error" role="alert">
                <p>The pickup menu could not be loaded. {message}</p>
                <button type="button" onClick={() => window.location.reload()}>Retry</button>
              </div>
            ) : products.length === 0 ? (
              <p className="pickup-notice">No pickup items are currently available.</p>
            ) : filteredProductGroups.length === 0 ? (
              <p className="pickup-notice">No menu items match that search.</p>
            ) : (
              <div className="pickup-product-groups">
                {filteredProductGroups.map((group, groupIndex) => (
                  <section key={group.category} id={categorySectionId(group.category)} className="pickup-product-group">
                    <div className="pickup-product-group-heading">
                      <h3>{group.category}</h3><span /><small>{group.products.length} items</small>
                    </div>
                    <div className="pickup-product-grid">
                      {group.products.map((product, index) => {
                        const availableStock = Math.max(0, Math.floor(product.available_stock));
                        const disabled = !product.is_available || availableStock === 0;
                        const image = resolveImageUrl(product.image_url);
                        const quantity = quantities[product.id] ?? 0;
                        const eagerImage = groupIndex === 0 && index < 4;
                        return (
                          <article
                            key={product.id}
                            className={`pickup-product-card${disabled ? " is-unavailable" : ""}${quantity > 0 ? " is-selected" : ""}`}
                          >
                            <div className="pickup-product-art">
                              {image
                                ? <img src={image} alt={product.name} loading={eagerImage ? "eager" : "lazy"} decoding="async" />
                                : <UtensilsCrossed aria-hidden="true" />}
                              <span className="pickup-product-price">{formatMoney(product.price)}</span>
                              <span className={`pickup-stock-pill${disabled ? " is-unavailable" : ""}`}>
                                {disabled ? "Not available" : `${availableStock} available`}
                              </span>
                            </div>
                            <div className="pickup-product-details">
                              <div><h4>{product.name}</h4><p>{product.category}</p></div>
                              <p className="pickup-product-description">{product.description ?? "House specialty"}</p>
                              {quantity > 0 ? (
                                <div className="pickup-product-quantity" aria-label={`Quantity of ${product.name}`}>
                                  <button type="button" aria-label={`Remove one ${product.name}`} onClick={() => adjustQuantity(product.id, -1)}>
                                    <Minus aria-hidden="true" />
                                  </button>
                                  <span aria-live="polite">{quantity}</span>
                                  <button
                                    type="button"
                                    aria-label={`Add one ${product.name}`}
                                    disabled={disabled || quantity >= Math.min(100, availableStock)}
                                    onClick={() => adjustQuantity(product.id, 1)}
                                  >
                                    <Plus aria-hidden="true" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  className="pickup-add-button"
                                  onClick={() => adjustQuantity(product.id, 1)}
                                  disabled={disabled}
                                >
                                  <Plus aria-hidden="true" /><span>{disabled ? "Unavailable" : "Add to cart"}</span>
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      {createPortal(
        <>
          {mobileOrderOpen && (
            <button
              type="button"
              className="pickup-sheet-backdrop"
              aria-label="Close order summary"
              onClick={() => setMobileOrderOpen(false)}
            />
          )}
          <aside
            ref={mobileOrderPanelRef}
            className={`pickup-order-panel${mobileOrderOpen ? " is-mobile-open" : ""}`}
            aria-label="Your pickup order"
            role={mobileOrderOpen && !contactDialogOpen && !successOrder ? "dialog" : "complementary"}
            aria-modal={mobileOrderOpen && !contactDialogOpen && !successOrder ? "true" : undefined}
            aria-labelledby="pickup-order-title"
            tabIndex={mobileOrderOpen ? -1 : undefined}
          >
            <div className="pickup-mobile-panel-top">
              <span />
              <button
                ref={mobileCloseButtonRef}
                type="button"
                className="pickup-mobile-close"
                aria-label="Close order summary"
                onClick={() => setMobileOrderOpen(false)}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            {orderPanelContent}
          </aside>
          {!mobileOrderOpen && !contactDialogOpen && !successOrder && (
            <div className="pickup-mobile-order-bar">
              <button
                ref={mobileOrderBarRef}
                type="button"
                onClick={() => setMobileOrderOpen(true)}
                aria-expanded={mobileOrderOpen}
                aria-label={`Open order summary, ${cartItemCount} ${cartItemCount === 1 ? "item" : "items"}, total ${formatMoney(total)}`}
              >
                <span className="pickup-mobile-bag"><ShoppingBag aria-hidden="true" /><small>{cartItemCount}</small></span>
                <span className="pickup-mobile-bar-copy"><strong>{cartItemCount === 0 ? "Your order" : `${cartItemCount} ${cartItemCount === 1 ? "item" : "items"}`}</strong><small>{cartItemCount === 0 ? "Choose something delicious" : formatMoney(total)}</small></span>
                <span className="pickup-mobile-bar-action">{cartItemCount === 0 ? "Browse menu" : "View order"}<ArrowRight aria-hidden="true" /></span>
              </button>
            </div>
          )}
          {contactDialogOpen && (
            <div
              className="pickup-dialog-backdrop"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setContactDialogOpen(false);
              }}
            >
              <section
                ref={contactDialogRef}
                className="pickup-contact-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="pickup-contact-title"
                aria-describedby="pickup-contact-description"
                tabIndex={-1}
              >
                <header className="pickup-dialog-header">
                  <div>
                    <p>JUST ONE LAST THING</p>
                    <h2 id="pickup-contact-title">Where can we reach you?</h2>
                    <span id="pickup-contact-description">We’ll call or message when your order is ready.</span>
                  </div>
                  <button type="button" aria-label="Close dialog" onClick={() => setContactDialogOpen(false)}><X aria-hidden="true" /></button>
                </header>
                <form className="pickup-contact-form" noValidate onSubmit={submitOrder}>
                  <label>
                    <span>Your name</span>
                    <span className="pickup-field-wrap"><UserRound aria-hidden="true" /><input autoComplete="name" maxLength={120} value={customerName} aria-invalid={Boolean(contactErrors.name)} aria-describedby={contactErrors.name ? "pickup-name-error" : undefined} onChange={(event) => {
                      setCustomerName(event.target.value);
                      setContactErrors((current) => ({ ...current, name: undefined }));
                    }} /></span>
                    {contactErrors.name && <small id="pickup-name-error" role="alert">{contactErrors.name}</small>}
                  </label>
                  <label>
                    <span>Mobile number</span>
                    <span className="pickup-field-wrap"><Phone aria-hidden="true" /><input type="tel" inputMode="numeric" autoComplete="tel" maxLength={11} placeholder="09XX XXX XXXX" value={customerPhone} aria-invalid={Boolean(contactErrors.phone)} aria-describedby={contactErrors.phone ? "pickup-phone-error" : undefined} onChange={(event) => {
                      setCustomerPhone(event.target.value.replace(/\D/g, "").slice(0, 11));
                      setContactErrors((current) => ({ ...current, phone: undefined }));
                    }} /></span>
                    {contactErrors.phone && <small id="pickup-phone-error" role="alert">{contactErrors.phone}</small>}
                  </label>
                  <div className="pickup-dialog-summary">
                    <span>{cartItemCount} {cartItemCount === 1 ? "item" : "items"} · Pay at counter</span><strong>{formatMoney(total)}</strong>
                  </div>
                  <p className="pickup-dialog-time">Pickup time <strong>{formatTime12(pickupTime)}</strong></p>
                  {checkoutError && <p className="pickup-inline-error" role="alert">{checkoutError}</p>}
                  <button type="submit" className="pickup-confirm-button" disabled={submitting || cart.length === 0}>
                    <span>{submitting ? "Sending..." : "Send pickup order"}</span><ArrowRight aria-hidden="true" />
                  </button>
                  <button type="button" className="pickup-dialog-back" onClick={() => setContactDialogOpen(false)}>Back to order</button>
                </form>
              </section>
            </div>
          )}
          {successOrder && (
            <div className="pickup-success-backdrop" onMouseDown={(event) => {
              if (event.target === event.currentTarget) closeSuccess();
            }}>
              <section className="pickup-success-dialog" role="dialog" aria-modal="true" aria-labelledby="pickup-success-title" tabIndex={-1} ref={successDialogRef}>
                <button type="button" className="pickup-success-close" aria-label="Close dialog" onClick={closeSuccess}><X aria-hidden="true" /></button>
                <div className="pickup-confetti" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /></div>
                <div className="pickup-success-icon"><Clock3 aria-hidden="true" /></div>
                <p className="pickup-success-eyebrow">PICKUP ORDER</p>
                <h2 id="pickup-success-title">Your order is sent.</h2>
                <p className="pickup-success-copy">Staff will review it shortly. Your order is not confirmed until it is approved.</p>
                <div className="pickup-reference-chip">
                  <span>ORDER REFERENCE</span>
                  <strong title={successOrder.order.order_number}>{shortRef(successOrder.order.order_number)}</strong>
                  <button type="button" onClick={() => void copyReference(successOrder.order.order_number)}><Copy aria-hidden="true" />{referenceCopied ? "Copied" : "Copy"}</button>
                </div>
                <span className="pickup-pending-pill"><span />Pending approval</span>
                <div className="pickup-status-tracker" aria-label="Order status: Pending approval">
                  <div className="is-current"><span>1</span><strong>Sent</strong></div><i />
                  <div><span>2</span><strong>Approved</strong></div><i />
                  <div><span>3</span><strong>Ready</strong></div>
                </div>
                <div className="pickup-success-details">
                  <PickupDetail label="Pickup time" value={formatPickupDate(successOrder.order.pickup_time ?? pickupDateTime(pickupTime))} />
                  <div className="pickup-success-detail"><span>Items</span><strong>{successOrder.order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}</strong></div>
                  <PickupDetail label="Total" value={formatMoney(successOrder.order.total)} />
                  <PickupDetail label="Payment" value={`${successOrder.order.payment_plan === "pay_at_pickup" ? "Pay at pickup" : humanizeEnum(successOrder.order.payment_plan)} · ${humanizeEnum(successOrder.order.payment_status)}`} />
                </div>
                <button type="button" className="pickup-success-primary" onClick={() => {
                  setQuantities({});
                  setPickupTime("");
                  setPickupTimeError("");
                  setSuccessOrder(null);
                }}>Make another order</button>
                <Link className="pickup-success-link" to={`/reservation/status?bookingId=${encodeURIComponent(successOrder.order.order_number)}`} state={{ pickupPhone: successOrder.phone }} onClick={() => setSuccessOrder(null)}>See order status <ArrowRight aria-hidden="true" /></Link>
              </section>
            </div>
          )}
          {homeCurtainActive && (
            <div className="pickup-home-curtain" aria-hidden="true">
              <svg viewBox="0 0 160 110"><path d="M25 67c0-23 23-42 55-42s55 19 55 42-23 31-55 31-55-8-55-31Z" /><path d="M39 59c0-14 17-26 41-26s41 12 41 26-17 20-41 20-41-6-41-20Z" /><path d="M56 52c0-6 10-12 24-12s24 6 24 12-10 9-24 9-24-3-24-9Z" /><circle cx="80" cy="52" r="5" /></svg>
              <span>Taking you home</span>
            </div>
          )}
        </>,
        document.body
      )}
    </>
  );
}

function PickupLocation({ openingHours, hoursError }: { openingHours: string | null; hoursError: string }) {
  return (
    <section className="pickup-location" aria-label="Pickup location">
      <p className="pickup-card-eyebrow">PICKUP LOCATION</p>
      <div className="pickup-location-address">
        <span><MapPin aria-hidden="true" /></span>
        <div><strong>Katana Sushi</strong><small>Front counter pickup</small></div>
      </div>
      <div className="pickup-location-row">
        <span>Open today</span>
        {openingHours
          ? <strong>{openingHours}</strong>
          : hoursError
            ? <strong role="alert">Hours unavailable</strong>
            : <strong>Loading hours...</strong>}
      </div>
      {hoursError && <p className="pickup-hours-error" role="alert">Could not load opening hours: {hoursError}</p>}
    </section>
  );
}

function PickupTimeCard({
  value,
  error,
  isOpen,
  onOpenChange,
  onChange
}: {
  value: string;
  error: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (value: string) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const slots = Array.from({ length: 17 }, (_, index) => {
    const minutes = 13 * 60 + index * 30;
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  });

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    const focusable = () => dialog?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)");
    focusable()?.[0]?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onOpenChange(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key !== "Tab") return;
      const elements = focusable();
      if (!elements?.length) return;
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onOpenChange]);

  function closePicker() {
    onOpenChange(false);
    triggerRef.current?.focus();
  }

  return (
    <section className="pickup-time-card" aria-label="Pickup time">
      <div className="pickup-time-heading">
        <div><p className="pickup-card-eyebrow">PICKUP TIME</p><span>Choose when to collect your order</span></div>
        <strong>{value ? formatTime12(value) : "Required"}</strong>
      </div>
      <button
        ref={triggerRef}
        type="button"
        className="pickup-time-trigger"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={value ? `Pickup time: ${formatTime12(value)}. Change pickup time` : "Choose pickup time"}
        onClick={() => onOpenChange(true)}
      >
        <Clock3 aria-hidden="true" />
        <span>{value ? formatTime12(value) : "Choose a pickup time"}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      <small className="pickup-time-help">Pickup is available from 1:00 PM until 9:00 PM.</small>
      {error && <small className="pickup-time-error" role="alert">{error}</small>}
      {isOpen && createPortal(
        <div
          className="pickup-time-popup-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePicker();
          }}
        >
          <section
            ref={dialogRef}
            className="pickup-time-popup"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pickup-time-popup-title"
          >
            <header>
              <div>
                <p className="pickup-card-eyebrow">PICKUP TIME</p>
                <h3 id="pickup-time-popup-title">Choose a time</h3>
              </div>
              <button type="button" className="pickup-time-popup-close" aria-label="Close pickup time choices" onClick={closePicker}>
                <X aria-hidden="true" />
              </button>
            </header>
            <div className="pickup-time-popup-slots">
              {slots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  className={`pickup-time-slot${value === slot ? " is-selected" : ""}`}
                  aria-pressed={value === slot}
                  onClick={() => {
                    onChange(slot);
                    closePicker();
                  }}
                >
                  {formatTime12(slot)}
                </button>
              ))}
            </div>
            <label className="pickup-custom-time">
              <span>Or choose another time</span>
              <input
                type="time"
                min="13:00"
                max="21:00"
                step={900}
                value={value}
                onChange={(event) => {
                  onChange(event.target.value);
                  if (isValidPickupTime(event.target.value)) closePicker();
                }}
              />
            </label>
          </section>
        </div>,
        document.body
      )}
    </section>
  );
}

function PickupDetail({ label, value }: { label: string; value: string }) {
  return <div className="pickup-success-detail"><span>{label}</span><strong>{value}</strong></div>;
}

