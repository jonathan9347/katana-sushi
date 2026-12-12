import { flushSync } from "react-dom";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject, type TouchEvent } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Heart,
  Home,
  LayoutDashboard,
  MapPin,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Users,
  UtensilsCrossed,
  X,
} from "lucide-react";
import "./prototype.css";

type ScreenId = "home" | "menu" | "reservation" | "staff";
type ViewportId = "phone" | "tablet" | "desktop";
type Product = { id: string; name: string; description: string; price: number; image: string; category: string };
type CartLine = { product: Product; quantity: number };

const screens: { id: ScreenId; label: string }[] = [
  { id: "home", label: "Customer home" },
  { id: "menu", label: "Menu + cart" },
  { id: "reservation", label: "Reservation flow" },
  { id: "staff", label: "Staff dashboard" },
];

const viewports: { id: ViewportId; label: string }[] = [
  { id: "phone", label: "Phone" },
  { id: "tablet", label: "Tablet" },
  { id: "desktop", label: "Desktop" },
];

const products: Product[] = [
  {
    id: "salmon-aburi",
    name: "Salmon Aburi",
    description: "Torch-seared salmon, citrus tare, and a quiet touch of smoke.",
    price: 385,
    image: "/uploads/products/1783610781180-838073633-Futo-Salmon.jpg",
    category: "Signature",
  },
  {
    id: "rainbow-roll",
    name: "Rainbow Roll",
    description: "Tuna, salmon, and avocado layered over seasoned rice.",
    price: 420,
    image: "/uploads/products/1783611372592-393870207-Rainbow-Roll.jpg",
    category: "Signature",
  },
  {
    id: "mango-aburi",
    name: "Mango Chili Aburi",
    description: "Sweet mango, a little heat, and gently seared salmon.",
    price: 360,
    image: "/uploads/products/1783611292790-996369322-Mango-Chili-Aburi.jpg",
    category: "Aburi",
  },
  {
    id: "ebi-imperial",
    name: "Ebi Imperial",
    description: "Crisp prawn, cool cucumber, and house-made cream.",
    price: 395,
    image: "/uploads/products/1783611254139-996369324-Ebi-Imperial.jpg",
    category: "Aburi",
  },
  {
    id: "salmon-sashimi",
    name: "Salmon Sashimi",
    description: "Six clean cuts, chilled carefully and served simply.",
    price: 450,
    image: "/uploads/products/1783674467661-100156195-Salmon-Sashimi.jpg",
    category: "Sashimi",
  },
  {
    id: "classic-platter",
    name: "Classic Platter",
    description: "A generous selection made for sharing at the table.",
    price: 1180,
    image: "/uploads/products/1783674841380-395705452-Large-Classic-Platter-40pcs.jpg",
    category: "Sashimi",
  },
];

const categories = ["Signature", "Aburi", "Sashimi"];
const days = ["Today · 7 Dec", "Tue · 8 Dec", "Wed · 9 Dec"];
const times = ["6:00 PM", "6:30 PM", "7:00 PM", "7:30 PM"];
const formatPrice = (value: number) => `₱${value.toLocaleString("en-PH")}`;

type DocumentWithViewTransition = Document & {
  startViewTransition?: (callback: () => void) => { finished: Promise<void> };
};

function runSharedTransition(update: () => void) {
  const documentWithTransition = document as DocumentWithViewTransition;
  if (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    !documentWithTransition.startViewTransition
  ) {
    update();
    return;
  }

  try {
    const transition = documentWithTransition.startViewTransition(() => flushSync(update));
    void transition.finished.catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Prototype shared transition failed.", error);
    });
  } catch (error) {
    console.error("Prototype shared transition could not start.", error);
    update();
  }
}

function WaveMark({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 220 34" fill="none" aria-hidden="true">
      <path d="M1 17c13-14 25-14 38 0s25 14 38 0 25-14 38 0 25 14 38 0 25-14 38 0 25 14 38 0" />
      <path d="M1 27c13-14 25-14 38 0s25 14 38 0 25-14 38 0 25 14 38 0 25-14 38 0 25 14 38 0" />
    </svg>
  );
}

function SkeletonBlock({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`bp-skeleton ${className}`} />;
}

function ScreenSkeleton({ screen }: { screen: ScreenId }) {
  return (
    <div className={`bp-skeleton-layout bp-skeleton-layout--${screen}`} role="status" aria-label="Loading preview">
      {screen === "home" ? (
        <>
          <SkeletonBlock className="bp-skeleton-hero" />
          <div className="bp-skeleton-row">{[1, 2, 3].map((item) => <SkeletonBlock key={item} />)}</div>
        </>
      ) : screen === "menu" ? (
        <>
          <SkeletonBlock className="bp-skeleton-title" />
          <div className="bp-skeleton-row">{[1, 2, 3, 4].map((item) => <SkeletonBlock key={item} className="bp-skeleton-product" />)}</div>
        </>
      ) : screen === "reservation" ? (
        <>
          <SkeletonBlock className="bp-skeleton-title" />
          <SkeletonBlock className="bp-skeleton-form" />
          <SkeletonBlock className="bp-skeleton-action" />
        </>
      ) : (
        <>
          <SkeletonBlock className="bp-skeleton-title" />
          <div className="bp-skeleton-row">{[1, 2, 3, 4].map((item) => <SkeletonBlock key={item} className="bp-skeleton-metric" />)}</div>
          <SkeletonBlock className="bp-skeleton-form" />
        </>
      )}
      <span className="bp-sr-only">Loading design preview</span>
    </div>
  );
}

function ScreenNavigation({
  current,
  onChange,
}: {
  current: ScreenId;
  onChange: (screen: ScreenId) => void;
}) {
  return (
    <nav className="bp-screen-switcher" aria-label="Prototype screens">
      {screens.map(({ id, label }, index) => (
        <button
          className={`bp-switcher-button${current === id ? " is-active" : ""}`}
          key={id}
          type="button"
          aria-current={current === id ? "page" : undefined}
          onClick={() => onChange(id)}
        >
          <span className="bp-switcher-index">0{index + 1}</span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

function PrototypeHeader({
  screen,
  viewport,
  onScreenChange,
  onViewportChange,
  onReplaySkeleton,
  canGoBack,
  onBack,
}: {
  screen: ScreenId;
  viewport: ViewportId;
  onScreenChange: (screen: ScreenId) => void;
  onViewportChange: (viewport: ViewportId) => void;
  onReplaySkeleton: () => void;
  canGoBack: boolean;
  onBack: () => void;
}) {
  return (
    <header className="bp-prototype-header">
      <div className="bp-brand-lockup">
        <span className="bp-brand-mark">K</span>
        <div>
          <p>Katana Sushi <span>/ Bold direction</span></p>
          <span className="bp-prototype-kicker">Clickable design prototype · local mock data</span>
        </div>
      </div>
      <div className="bp-controls">
        <button className="bp-quiet-control" type="button" onClick={onBack} disabled={!canGoBack} aria-label="Go back one preview">
          <ArrowLeft size={16} /> Back
        </button>
        <div className="bp-device-switcher" role="group" aria-label="Preview width">
          {viewports.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={viewport === id ? "is-active" : ""}
              aria-pressed={viewport === id}
              onClick={() => onViewportChange(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button className="bp-quiet-control bp-skeleton-control" type="button" onClick={onReplaySkeleton}>
          <Sparkles size={15} /> Replay skeleton
        </button>
      </div>
      <ScreenNavigation current={screen} onChange={onScreenChange} />
    </header>
  );
}

function CustomerHeader({ onHome, onMenu, onReserve }: { onHome: () => void; onMenu: () => void; onReserve: () => void }) {
  return (
    <header className="bp-customer-header">
      <button className="bp-wordmark" type="button" onClick={onHome} aria-label="Katana Sushi home">
        <span className="bp-wordmark-icon">K</span><span>KATANA <i>SUSHI</i></span>
      </button>
      <nav className="bp-customer-nav" aria-label="Customer navigation">
        <button type="button" onClick={onMenu}>Menu</button>
        <button type="button" onClick={onReserve}>Reservations</button>
      </nav>
      <button className="bp-small-cta" type="button" onClick={onMenu}>Order <ArrowRight size={15} /></button>
    </header>
  );
}

function useScrollReveal(rootRef: RefObject<HTMLElement>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const reveal = (element: Element) => element.classList.add("is-revealed");
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.querySelectorAll(".bp-reveal").forEach(reveal);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        reveal(entry.target);
        observer.unobserve(entry.target);
      });
    }, { root, threshold: 0.08, rootMargin: "0px 0px -24px 0px" });
    root.querySelectorAll(".bp-reveal").forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [rootRef]);
}

function HomeScreen({ onMenu, onReserve }: { onMenu: () => void; onReserve: () => void }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useScrollReveal(scrollRef);
  return (
    <div className="bp-scroll-page bp-home" ref={scrollRef}>
      <CustomerHeader onHome={() => window.scrollTo({ top: 0 })} onMenu={onMenu} onReserve={onReserve} />
      <section className="bp-home-hero">
        <img className="bp-home-hero-image" src="/images/sushi2.png" alt="Freshly prepared sushi served at Katana Sushi" />
        <div className="bp-home-hero-shade" />
        <div className="bp-home-hero-copy">
          <p className="bp-eyebrow bp-eyebrow--light">A little ritual, made fresh</p>
          <h1>Made with<br /><em>intention.</em></h1>
          <p>Thoughtful cuts. Warm rice. A table worth slowing down for.</p>
          <button className="bp-primary-button bp-primary-button--light" type="button" onClick={onMenu}>
            Explore the menu <ArrowRight size={17} />
          </button>
        </div>
        <div className="bp-hero-caption"><span>01 — Katana, prepared daily</span><WaveMark /></div>
        <span className="bp-hero-side-note">CRAFTED FOR THE TABLE · EST. 2018</span>
      </section>
      <section className="bp-home-intro bp-content-width bp-reveal">
        <div>
          <p className="bp-eyebrow">The Katana table</p>
          <h2>Good food.<br /><em>Good company.</em></h2>
        </div>
        <p>From a quick lunch to a long evening together, find your way to something made with care.</p>
      </section>
      <section className="bp-entry-grid bp-content-width" aria-label="Explore Katana Sushi">
        <button className="bp-entry-card bp-entry-card--menu bp-reveal" type="button" onClick={onMenu}>
          <img src="/images/sushi2.png" alt="" loading="lazy" />
          <span className="bp-entry-overline">01 / THE MENU</span>
          <span className="bp-entry-title">Find your<br />favourite.</span>
          <span className="bp-entry-link">Browse the menu <ArrowRight size={16} /></span>
        </button>
        <button className="bp-entry-card bp-entry-card--reserve bp-reveal" type="button" onClick={onReserve}>
          <img src="/images/sushi4.png" alt="" loading="lazy" />
          <span className="bp-entry-overline">02 / YOUR TABLE</span>
          <span className="bp-entry-title">Make a night<br />of it.</span>
          <span className="bp-entry-link">Reserve a table <ArrowRight size={16} /></span>
        </button>
        <button className="bp-entry-card bp-entry-card--pickup bp-reveal" type="button" onClick={onMenu}>
          <img src="/images/sushi5.png" alt="" loading="lazy" />
          <span className="bp-entry-overline"><MapPin size={11} /> 03 / TO YOUR DOOR</span>
          <span className="bp-entry-title">A good thing<br />to take home.</span>
          <span className="bp-entry-link">Order to go <ArrowRight size={16} /></span>
        </button>
      </section>
      <footer className="bp-customer-footer">
        <span>Katana Sushi <i>·</i> Made for sharing</span>
        <span>Open daily · 11:00 AM—10:00 PM</span>
      </footer>
    </div>
  );
}

function ProductCard({
  product,
  selectedProduct,
  onOpen,
  onAdd,
}: {
  product: Product;
  selectedProduct: Product | null;
  onOpen: (product: Product) => void;
  onAdd: (product: Product) => void;
}) {
  const isSelected = selectedProduct?.id === product.id;
  return (
    <article className="bp-product-card bp-reveal">
      <button
        className="bp-product-image-button"
        type="button"
        onClick={() => onOpen(product)}
        aria-label={`View ${product.name} details`}
      >
        <img
          className="bp-product-image"
          src={product.image}
          alt={product.name}
          loading="lazy"
          style={{ viewTransitionName: isSelected ? "none" : `bp-${product.id}` }}
        />
        <span className="bp-product-category">{product.category}</span>
        <span className="bp-product-image-action"><Search size={16} /> View</span>
      </button>
      <div className="bp-product-info">
        <div>
          <button className="bp-product-name" type="button" onClick={() => onOpen(product)}>{product.name}</button>
          <p>{product.description}</p>
          <strong className="bp-price">{formatPrice(product.price)}</strong>
        </div>
        <div className="bp-product-actions">
          <button className="bp-icon-button" type="button" aria-label={`Add ${product.name} to favourites`}><Heart size={17} /></button>
          <button className="bp-add-button" type="button" onClick={() => onAdd(product)} aria-label={`Add ${product.name} to cart`}><Plus size={18} /></button>
        </div>
      </div>
    </article>
  );
}

function MenuScreen({
  onHome,
  onReserve,
  onOpenProduct,
  onAdd,
  selectedProduct,
  cartCount,
  onOpenCart,
  loading,
}: {
  onHome: () => void;
  onReserve: () => void;
  onOpenProduct: (product: Product) => void;
  onAdd: (product: Product) => void;
  selectedProduct: Product | null;
  cartCount: number;
  onOpenCart: () => void;
  loading: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeCategory, setActiveCategory] = useState(categories[0]);
  useScrollReveal(scrollRef);
  const productGroups = useMemo(() => categories.map((category) => ({
    category,
    items: products.filter((product) => product.category === category),
  })), []);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActiveCategory((visible.target as HTMLElement).dataset.category ?? categories[0]);
    }, { root, rootMargin: "-145px 0px -62% 0px", threshold: 0 });
    root.querySelectorAll<HTMLElement>("[data-category]").forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  function jumpTo(category: string) {
    rootSection(category)?.scrollIntoView({ block: "start", behavior: "instant" });
    setActiveCategory(category);
  }

  function rootSection(category: string) {
    return scrollRef.current?.querySelector<HTMLElement>(`[data-category="${category}"]`);
  }

  if (loading) return <ScreenSkeleton screen="menu" />;

  return (
    <div className="bp-menu-page bp-scroll-page" ref={scrollRef}>
      <CustomerHeader onHome={onHome} onMenu={() => jumpTo(categories[0])} onReserve={onReserve} />
      <section className="bp-menu-intro bp-content-width">
        <div>
          <p className="bp-eyebrow">Made fresh, every day</p>
          <h1>The menu<span>.</span></h1>
        </div>
        <p>Something familiar. Something new.<br />Always made with care.</p>
      </section>
      <div className="bp-menu-category-wrap">
        <nav className="bp-category-nav" aria-label="Menu categories">
          {categories.map((category) => (
            <button
              key={category}
              className={activeCategory === category ? "is-active" : ""}
              type="button"
              aria-current={activeCategory === category ? "location" : undefined}
              onClick={() => jumpTo(category)}
            >
              {category}
            </button>
          ))}
        </nav>
        <button className="bp-cart-trigger" type="button" onClick={onOpenCart} aria-label={`Open cart, ${cartCount} items`}>
          <ShoppingBag size={17} /><span>Cart</span><b key={cartCount}>{cartCount}</b>
        </button>
      </div>
      <main className="bp-menu-content bp-content-width">
        <aside className="bp-menu-aside">
          <p className="bp-eyebrow">A note from the kitchen</p>
          <p>Each roll is assembled to order. Take your time finding the one.</p>
          <WaveMark />
        </aside>
        <div className="bp-menu-groups">
          {productGroups.map(({ category, items }) => (
            <section className="bp-menu-section" data-category={category} key={category} aria-labelledby={`bp-category-${category}`}>
              <div className="bp-section-heading">
                <div><p className="bp-eyebrow">From the counter</p><h2 id={`bp-category-${category}`}>{category}<span>.</span></h2></div>
                <span>0{categories.indexOf(category) + 1} / 03</span>
              </div>
              <div className="bp-product-grid">
                {items.map((product) => (
                  <ProductCard key={product.id} product={product} selectedProduct={selectedProduct} onOpen={onOpenProduct} onAdd={onAdd} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
      <footer className="bp-customer-footer"><span>Good things take time <i>·</i> Freshly made to order</span></footer>
    </div>
  );
}

function FocusSheet({
  title,
  label,
  children,
  onClose,
  onTouchStart,
  onTouchEnd,
}: {
  title: string;
  label: string;
  children: ReactNode;
  onClose: () => void;
  onTouchStart: (event: TouchEvent<HTMLElement>) => void;
  onTouchEnd: (event: TouchEvent<HTMLElement>) => void;
}) {
  const sheetRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseRef.current();
      if (event.key !== "Tab" || !sheetRef.current) return;
      const focusable = Array.from(sheetRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, []);

  return (
    <div className="bp-sheet-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        className="bp-bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby="bp-sheet-title"
        ref={sheetRef}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div className="bp-sheet-handle" aria-hidden="true"><span /></div>
        <header className="bp-sheet-header">
          <div><p className="bp-eyebrow">Katana / the counter</p><h2 id="bp-sheet-title">{title}</h2></div>
          <button ref={closeRef} className="bp-icon-button bp-close-button" type="button" onClick={onClose} aria-label="Close sheet"><X size={20} /></button>
        </header>
        {children}
      </section>
    </div>
  );
}

function ProductSheet({
  product,
  onClose,
  onAdd,
}: {
  product: Product;
  onClose: () => void;
  onAdd: (product: Product, quantity: number) => void;
}) {
  const [quantity, setQuantity] = useState(1);
  const touchStart = useRef<number | null>(null);
  const onTouchStart = (event: TouchEvent<HTMLElement>) => { touchStart.current = event.touches[0]?.clientY ?? null; };
  const onTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const end = event.changedTouches[0]?.clientY;
    if (touchStart.current !== null && end !== undefined && end - touchStart.current > 96) onClose();
    touchStart.current = null;
  };

  return (
    <FocusSheet title={product.name} label={`${product.name} details`} onClose={onClose} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="bp-product-sheet-body">
        <img className="bp-sheet-product-image" src={product.image} alt={product.name} style={{ viewTransitionName: `bp-${product.id}` }} />
        <div className="bp-sheet-product-copy">
          <p className="bp-eyebrow">{product.category} / prepared to order</p>
          <p>{product.description}</p>
          <div className="bp-sheet-price-row">
            <strong className="bp-price">{formatPrice(product.price)}</strong>
            <div className="bp-quantity-control" aria-label="Quantity">
              <button type="button" aria-label="Decrease quantity" onClick={() => setQuantity((value) => Math.max(1, value - 1))}><Minus size={16} /></button>
              <output key={quantity} aria-live="polite">{quantity}</output>
              <button type="button" aria-label="Increase quantity" onClick={() => setQuantity((value) => value + 1)}><Plus size={16} /></button>
            </div>
          </div>
          <button className="bp-primary-button bp-sheet-add" type="button" onClick={() => onAdd(product, quantity)}>
            Add to your order <span key={quantity}>{formatPrice(product.price * quantity)}</span><ArrowRight size={17} />
          </button>
        </div>
      </div>
    </FocusSheet>
  );
}

function CartSheet({
  lines,
  onClose,
  onChangeQuantity,
  onCheckout,
}: {
  lines: CartLine[];
  onClose: () => void;
  onChangeQuantity: (productId: string, delta: number) => void;
  onCheckout: () => void;
}) {
  const touchStart = useRef<number | null>(null);
  const total = lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
  const onTouchStart = (event: TouchEvent<HTMLElement>) => { touchStart.current = event.touches[0]?.clientY ?? null; };
  const onTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const end = event.changedTouches[0]?.clientY;
    if (touchStart.current !== null && end !== undefined && end - touchStart.current > 96) onClose();
    touchStart.current = null;
  };
  return (
    <FocusSheet title="Your order" label="Cart" onClose={onClose} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="bp-cart-sheet-body">
        {lines.length ? lines.map(({ product, quantity }) => (
          <article className="bp-cart-line" key={product.id}>
            <img src={product.image} alt="" />
            <div><strong>{product.name}</strong><span>{formatPrice(product.price)}</span></div>
            <div className="bp-quantity-control bp-quantity-control--small">
              <button type="button" aria-label={`Remove one ${product.name}`} onClick={() => onChangeQuantity(product.id, -1)}><Minus size={14} /></button>
              <output key={quantity}>{quantity}</output>
              <button type="button" aria-label={`Add one ${product.name}`} onClick={() => onChangeQuantity(product.id, 1)}><Plus size={14} /></button>
            </div>
          </article>
        )) : (
          <div className="bp-cart-empty"><ShoppingBag size={24} /><strong>Your order starts here.</strong><span>Add a favourite from the menu.</span></div>
        )}
        <div className="bp-cart-total"><span>Total</span><strong className="bp-price" key={total}>{formatPrice(total)}</strong></div>
        <button className="bp-primary-button bp-sheet-add" type="button" disabled={!lines.length} onClick={onCheckout}>
          Continue to pickup <ArrowRight size={17} />
        </button>
      </div>
    </FocusSheet>
  );
}

function ReservationScreen({
  onHome,
  loading,
}: {
  onHome: () => void;
  loading: boolean;
}) {
  const [step, setStep] = useState(0);
  const [day, setDay] = useState(days[0]);
  const [time, setTime] = useState(times[1]);
  const [guests, setGuests] = useState(2);
  const [name, setName] = useState("Aiko Tanaka");
  const [email, setEmail] = useState("aiko@example.com");
  const [success, setSuccess] = useState(false);

  if (loading) return <ScreenSkeleton screen="reservation" />;
  if (success) {
    return (
      <div className="bp-scroll-page bp-reservation-page">
        <CustomerHeader onHome={onHome} onMenu={onHome} onReserve={onHome} />
        <section className="bp-success-scene">
          <div className="bp-success-mark"><Check size={30} /></div>
          <p className="bp-eyebrow">A place is set for you</p>
          <h1>See you<br /><em>at the table.</em></h1>
          <p className="bp-success-copy">Your preview reservation is ready. This is a prototype confirmation—nothing has been sent.</p>
          <div className="bp-confirmation-card">
            <span>YOUR TABLE</span><strong>{day.split("·")[0]} · {time}</strong><span>{guests} guests · {name}</span>
          </div>
          <button className="bp-primary-button" type="button" onClick={() => { setSuccess(false); setStep(0); }}>
            Make another reservation <ArrowRight size={16} />
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="bp-scroll-page bp-reservation-page">
      <CustomerHeader onHome={onHome} onMenu={onHome} onReserve={onHome} />
      <main className="bp-wizard-shell">
        <div className="bp-wizard-intro">
          <p className="bp-eyebrow">Your table / 03 steps</p>
          <h1>{step === 0 ? <>Make a<br /><em>reservation.</em></> : step === 1 ? <>A few details<br /><em>for the table.</em></> : <>Take a moment<br /><em>to review.</em></>}</h1>
          <p>A good evening starts with a place to sit.</p>
          <WaveMark />
        </div>
        <div className="bp-wizard-card">
          <div className="bp-wizard-progress" aria-label={`Step ${step + 1} of 3`}>
            {["When", "Who", "Confirm"].map((label, index) => (
              <div className={index <= step ? "is-current" : ""} key={label}>
                <span>{index < step ? <Check size={13} /> : `0${index + 1}`}</span><b>{label}</b>
              </div>
            ))}
          </div>
          <div className="bp-wizard-step" key={step}>
            {step === 0 ? (
              <>
                <div className="bp-form-heading"><CalendarDays size={18} /><div><strong>Choose a day</strong><span>Find a time that feels right.</span></div></div>
                <div className="bp-choice-grid bp-choice-grid--days">
                  {days.map((choice) => <button key={choice} type="button" className={day === choice ? "is-selected" : ""} onClick={() => setDay(choice)}>{choice}</button>)}
                </div>
                <div className="bp-form-heading bp-form-heading--spaced"><Clock3 size={18} /><div><strong>Choose a time</strong><span>Availability shown for this preview.</span></div></div>
                <div className="bp-choice-grid bp-choice-grid--times">
                  {times.map((choice) => <button key={choice} type="button" className={time === choice ? "is-selected" : ""} onClick={() => setTime(choice)}>{choice}</button>)}
                </div>
                <div className="bp-guest-row">
                  <div><Users size={18} /><span>Guests</span></div>
                  <div className="bp-quantity-control"><button type="button" aria-label="One fewer guest" onClick={() => setGuests((value) => Math.max(1, value - 1))}><Minus size={15} /></button><output key={guests}>{guests}</output><button type="button" aria-label="One more guest" onClick={() => setGuests((value) => value + 1)}><Plus size={15} /></button></div>
                </div>
              </>
            ) : step === 1 ? (
              <div className="bp-contact-fields">
                <div className="bp-form-heading"><Users size={18} /><div><strong>Who are we welcoming?</strong><span>Just the details for your reservation.</span></div></div>
                <label>Name<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></label>
                <label>Email<input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" /></label>
                <div className="bp-inline-note"><Check size={15} /> Your details stay in this local prototype.</div>
              </div>
            ) : (
              <div className="bp-review-card">
                <div className="bp-form-heading"><CalendarDays size={18} /><div><strong>One last look</strong><span>Review your preview reservation.</span></div></div>
                <div className="bp-review-row"><span>Date</span><strong>{day}</strong></div>
                <div className="bp-review-row"><span>Time</span><strong>{time}</strong></div>
                <div className="bp-review-row"><span>Guests</span><strong>{guests}</strong></div>
                <div className="bp-review-row"><span>Name</span><strong>{name || "Your name"}</strong></div>
                <p className="bp-inline-note"><Check size={15} /> Demo only. No reservation will be submitted.</p>
              </div>
            )}
          </div>
          <div className="bp-wizard-actions">
            {step > 0 && <button className="bp-secondary-button" type="button" onClick={() => setStep((value) => value - 1)}><ArrowLeft size={16} /> Back</button>}
            <button className="bp-primary-button" type="button" onClick={() => step === 2 ? setSuccess(true) : setStep((value) => value + 1)}>
              {step === 2 ? "Confirm preview" : "Continue"} <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const points = values.map((value, index) => `${(index / (values.length - 1)) * 100},${32 - value}`).join(" ");
  return (
    <svg className="bp-sparkline" viewBox="0 0 100 36" role="img" aria-label="Trend is rising over the last seven days">
      <polyline points={points} fill="none" vectorEffect="non-scaling-stroke" />
      <circle cx="100" cy={32 - values[values.length - 1]} r="2.5" />
    </svg>
  );
}

function StaffDashboard({ loading }: { loading: boolean }) {
  const [staffNotice, setStaffNotice] = useState("");
  const metrics = [
    { label: "Today’s sales", value: "₱42,850", change: "+12.8%", Icon: BarChart3, points: [8, 15, 12, 21, 17, 26, 30] },
    { label: "Orders served", value: "128", change: "+8.2%", Icon: ShoppingBag, points: [8, 10, 9, 18, 15, 22, 27] },
    { label: "Tables occupied", value: "18 / 24", change: "75% seated", Icon: Users, points: [12, 10, 18, 16, 23, 24, 27] },
    { label: "Avg. preparation", value: "14 min", change: "On target", Icon: Clock3, points: [24, 22, 19, 20, 15, 17, 13] },
  ];
  return (
    <div className="bp-staff-shell">
      <aside className="bp-staff-rail">
        <div className="bp-staff-brand"><span>K</span><b>KATANA<small>OPERATIONS</small></b><WaveMark /></div>
        <nav aria-label="Staff navigation">
          <button className="is-active" type="button" aria-current="page"><LayoutDashboard size={18} /><span>Overview</span></button>
          <button type="button" onClick={() => setStaffNotice("Inventory view is outside this dashboard prototype.")}><Package size={18} /><span>Inventory</span></button>
          <button type="button" onClick={() => setStaffNotice("Reservations view is outside this dashboard prototype.")}><CalendarDays size={18} /><span>Reservations</span></button>
          <button type="button" onClick={() => setStaffNotice("Analytics view is outside this dashboard prototype.")}><Activity size={18} /><span>Analytics</span></button>
        </nav>
        <div className="bp-staff-rail-footer"><span className="bp-avatar">AK</span><span><b>Aiko K.</b><small>Manager</small></span></div>
      </aside>
      <div className="bp-staff-workspace">
        <header className="bp-staff-topbar">
          <div><span className="bp-staff-breadcrumb">Workspace</span><ChevronRight size={14} /><strong>Overview</strong></div>
          <div className="bp-staff-top-actions"><span className="bp-open-status"><i /> Service open</span><button className="bp-icon-button" type="button" aria-label="Notifications"><Bell size={18} /><i /></button><span className="bp-avatar bp-avatar--small">AK</span></div>
        </header>
        <main className="bp-staff-dashboard">
          <div className="bp-dashboard-heading"><div><p className="bp-eyebrow">Monday / 7 December 2026</p><h1>Good afternoon, Aiko<span>.</span></h1><p>Here’s the shape of service today.</p></div><button className="bp-outline-button" type="button" onClick={() => setStaffNotice("Showing today’s mock data.")}>Today <ChevronRight size={15} /></button></div>
          {staffNotice && <div className="bp-staff-notice" role="status">{staffNotice}<button type="button" onClick={() => setStaffNotice("")} aria-label="Dismiss message"><X size={14} /></button></div>}
          {loading ? <ScreenSkeleton screen="staff" /> : (
            <>
              <section className="bp-metric-grid" aria-label="Today at a glance">
                {metrics.map(({ label, value, change, Icon, points }) => (
                  <article className="bp-metric-card" key={label}>
                    <div className="bp-metric-top"><span>{label}</span><span className="bp-metric-icon"><Icon size={16} /></span></div>
                    <div className="bp-metric-main"><strong className="bp-price">{value}</strong><span className="bp-metric-change"><TrendingValue change={change} /></span></div>
                    <div className="bp-metric-bottom"><span>{change}</span><Sparkline values={points} /></div>
                  </article>
                ))}
              </section>
              <section className="bp-staff-lower-grid">
                <article className="bp-panel bp-sales-panel">
                  <div className="bp-panel-heading"><div><p className="bp-eyebrow">Service pulse</p><h2>Today, in motion</h2></div><button type="button" className="bp-period-button">This week <ChevronRight size={14} /></button></div>
                  <div className="bp-sales-summary"><strong className="bp-price">₱286,400</strong><span><i /> +9.4% this week</span></div>
                  <div className="bp-chart" role="img" aria-label="Sales trend rising through the week">
                    <div className="bp-chart-labels"><span>₱80k</span><span>₱40k</span><span>₱0</span></div>
                    <svg viewBox="0 0 620 180" preserveAspectRatio="none" aria-hidden="true">
                      <defs><linearGradient id="bp-chart-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#8c1d2c" stopOpacity=".22" /><stop offset="1" stopColor="#8c1d2c" stopOpacity="0" /></linearGradient></defs>
                      <path className="bp-chart-area" d="M0 139 C45 128 55 120 92 126 S155 96 186 112 S250 86 279 99 S344 66 372 79 S432 67 465 74 S531 36 558 50 S597 25 620 18 V180 H0Z" />
                      <path className="bp-chart-line" d="M0 139 C45 128 55 120 92 126 S155 96 186 112 S250 86 279 99 S344 66 372 79 S432 67 465 74 S531 36 558 50 S597 25 620 18" />
                    </svg>
                  </div>
                  <div className="bp-chart-days"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span></div>
                </article>
                <article className="bp-panel bp-activity-panel">
                  <div className="bp-panel-heading"><div><p className="bp-eyebrow">Live from the floor</p><h2>Service activity</h2></div><button type="button" className="bp-icon-button" aria-label="More activity options"><ChevronRight size={17} /></button></div>
                  <div className="bp-activity-list">
                    <div><span className="bp-activity-dot bp-activity-dot--red"><ShoppingBag size={14} /></span><p><strong>New order received</strong><span>Table 08 · Salmon Aburi × 2</span></p><time>2 min</time></div>
                    <div><span className="bp-activity-dot bp-activity-dot--green"><Check size={14} /></span><p><strong>Order served</strong><span>Table 14 · 6 items</span></p><time>8 min</time></div>
                    <div><span className="bp-activity-dot bp-activity-dot--gold"><Package size={14} /></span><p><strong>Stock running low</strong><span>Fresh salmon · 2.4 kg left</span></p><time>12 min</time></div>
                    <div><span className="bp-activity-dot bp-activity-dot--blue"><CalendarDays size={14} /></span><p><strong>Reservation checked in</strong><span>Tanaka · 4 guests</span></p><time>18 min</time></div>
                  </div>
                </article>
              </section>
              <section className="bp-floor-strip">
                <div><span className="bp-floor-icon"><UtensilsCrossed size={17} /></span><span><b>Dining room</b><small>18 of 24 tables in service</small></span></div>
                <div className="bp-floor-meter"><span style={{ width: "75%" }} /></div>
                <button type="button" onClick={() => setStaffNotice("Floor plan preview is outside this dashboard prototype.")}>View floor <ArrowRight size={15} /></button>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function TrendingValue({ change }: { change: string }) {
  const positive = change.startsWith("+");
  return <span className={positive ? "is-positive" : "is-neutral"}>{positive ? <ArrowRight size={12} /> : <Check size={12} />}{change}</span>;
}

export default function Prototype() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const params = new URLSearchParams(location.search);
  const requestedScreen = params.get("screen");
  const screen: ScreenId = screens.some(({ id }) => id === requestedScreen) ? requestedScreen as ScreenId : "home";
  const canGoBack = Boolean((location.state as { prototypeBack?: ScreenId } | null)?.prototypeBack);
  const [viewport, setViewport] = useState<ViewportId>("desktop");
  const [skeletonScreen, setSkeletonScreen] = useState<ScreenId | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartLines, setCartLines] = useState<CartLine[]>([]);
  const [toast, setToast] = useState("");
  const direction = navigationType === "POP" ? "back" : "forward";

  useEffect(() => {
    if (skeletonScreen === null) return;
    const timer = window.setTimeout(() => setSkeletonScreen(null), 900);
    return () => window.clearTimeout(timer);
  }, [skeletonScreen]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    setSelectedProduct(null);
    setCartOpen(false);
    setSkeletonScreen(null);
    setToast("");
  }, [location.key]);

  function navigateTo(next: ScreenId) {
    if (next === screen) return;
    navigate(`/dev/prototype?screen=${next}`, {
      state: { prototypeBack: screen, prototypeScreen: next },
    });
  }

  function goBack() {
    if (canGoBack) navigate(-1);
    else navigate("/dev/prototype", { replace: true });
  }

  function addToCart(product: Product, quantity = 1) {
    setCartLines((current) => {
      const found = current.find((line) => line.product.id === product.id);
      return found
        ? current.map((line) => line.product.id === product.id ? { ...line, quantity: line.quantity + quantity } : line)
        : [...current, { product, quantity }];
    });
    setSelectedProduct(null);
    setCartOpen(false);
    setToast(`${product.name} added to your order`);
  }

  function changeCartQuantity(productId: string, delta: number) {
    setCartLines((current) => current
      .map((line) => line.product.id === productId ? { ...line, quantity: line.quantity + delta } : line)
      .filter((line) => line.quantity > 0));
  }

  const cartCount = cartLines.reduce((sum, line) => sum + line.quantity, 0);
  const screenLabel = screens.find(({ id }) => id === screen)?.label ?? "Preview";

  return (
    <main className={`bp-prototype bp-prototype--${viewport}`}>
      <PrototypeHeader
        screen={screen}
        viewport={viewport}
        onScreenChange={navigateTo}
        onViewportChange={setViewport}
        onReplaySkeleton={() => setSkeletonScreen(screen)}
        canGoBack={canGoBack}
        onBack={goBack}
      />
      <section className={`bp-device-frame bp-device-frame--${viewport}`} aria-label={`${viewport} preview: ${screenLabel}`}>
        <div className={`bp-screen bp-screen--${direction}`} key={location.key}>
          {screen === "home" ? (
            skeletonScreen === "home"
              ? <ScreenSkeleton screen="home" />
              : <HomeScreen onMenu={() => navigateTo("menu")} onReserve={() => navigateTo("reservation")} />
          ) : screen === "menu" ? (
            <MenuScreen
              onHome={() => navigateTo("home")}
              onReserve={() => navigateTo("reservation")}
              onOpenProduct={(product) => runSharedTransition(() => setSelectedProduct(product))}
              onAdd={(product) => addToCart(product)}
              selectedProduct={selectedProduct}
              cartCount={cartCount}
              onOpenCart={() => setCartOpen(true)}
              loading={skeletonScreen === "menu"}
            />
          ) : screen === "reservation" ? (
            <ReservationScreen onHome={() => navigateTo("home")} loading={skeletonScreen === "reservation"} />
          ) : (
            <StaffDashboard loading={skeletonScreen === "staff"} />
          )}
        </div>
        {selectedProduct && (
          <ProductSheet
            key={`product-${selectedProduct.id}`}
            product={selectedProduct}
            onClose={() => runSharedTransition(() => setSelectedProduct(null))}
            onAdd={addToCart}
          />
        )}
        {cartOpen && <CartSheet lines={cartLines} onClose={() => setCartOpen(false)} onChangeQuantity={changeCartQuantity} onCheckout={() => { setCartOpen(false); setToast("Pickup checkout preview — no order was sent."); }} />}
        {toast && <div className="bp-toast" role="status"><Check size={16} />{toast}</div>}
      </section>
      <footer className="bp-prototype-footer">
        <span><i /> Development-only preview · No API calls · No order or reservation submitted</span>
        <span>{viewport} width <b>·</b> {screenLabel}</span>
      </footer>
    </main>
  );
}
