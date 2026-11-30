import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Heart,
  MapPin,
  Menu as MenuIcon,
  MoonStar,
  Phone,
  ShoppingBag,
  Sparkles,
  Star,
  SunMedium,
  UtensilsCrossed,
  X
} from "lucide-react";
import { api, resolveBackendImageUrl, resolveImageUrl } from "../../lib/api";

type Product = {
  id: string;
  name: string;
  category: string;
  price: string | number;
  description?: string | null;
  image_url?: string | null;
  is_available?: boolean;
};

const fallbackProducts: Product[] = [
  { id: "california", name: "California Maki", category: "Classic Roll", price: 290, description: "Crabstick, cucumber, mango", image_url: "/images/sushi2.png" },
  { id: "mango", name: "Mango Roll", category: "Classic Roll", price: 220, description: "Crabstick, mango, sesame", image_url: "/images/sushi4.png" },
  { id: "volcano", name: "Volcano Roll", category: "Special Roll", price: 220, description: "Crab, mango, cucumber", image_url: "/images/sushi5.png" },
  { id: "tuna", name: "Tuna Mayo Roll", category: "Classic Roll", price: 220, description: "Tuna mayo, cucumber", image_url: "/images/Menu-head.png" },
  { id: "crunchy", name: "Crunchy Roll", category: "Fried Roll", price: 240, description: "Crisp tempura flakes", image_url: "/images/sushi2.png" },
  { id: "salmon-nigiri", name: "Salmon Nigiri", category: "Nigiri", price: 170, description: "Fresh salmon over sushi rice", image_url: "/images/sushi4.png" },
  { id: "salmon-sashimi", name: "Salmon Sashimi", category: "Sashimi", price: 320, description: "Fresh sliced salmon", image_url: "/images/sushi5.png" },
  { id: "iced-tea", name: "House Iced Tea", category: "Beverage", price: 90, description: "Cold brewed tea", image_url: "/images/unli-dining.jpg" }
];

const PRODUCT_IMAGE_QUERY_OPTIONS = {
  staleTime: 5 * 60 * 1000,
  gcTime: 30 * 60 * 1000,
  refetchOnMount: false,
  refetchOnWindowFocus: false
};

const menuTints = ["menu-tint-red", "menu-tint-amber", "menu-tint-green", "menu-tint-blue"];

function money(value: string | number) {
  return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 }).format(Number(value));
}

function fallbackToBackendImage(element: HTMLImageElement, imageUrl?: string | null) {
  const backendImageUrl = resolveBackendImageUrl(imageUrl);

  if (backendImageUrl && element.src !== backendImageUrl) {
    element.src = backendImageUrl;
  }
}

function readPicks(): string[] {
  try {
    const saved = window.localStorage.getItem("katanaMenuPicks");
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    return Array.isArray(parsed) && parsed.every((id) => typeof id === "string") ? parsed : [];
  } catch (error) {
    console.error("Menu picks could not be read.", error);
    return [];
  }
}

function WavePattern({ mobile }: { mobile: boolean }) {
  const patternId = mobile ? "menu-seigaiha-mobile" : "menu-seigaiha-desktop";
  return (
    <svg className="menu-wave-pattern" viewBox="0 0 48 24" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <pattern id={patternId} width="48" height="24" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="white" strokeWidth="1">
            <path d="M-12 24a12 12 0 0 0 24 0M-8 24a8 8 0 0 0 16 0M-4 24a4 4 0 0 0 8 0" />
            <path d="M12 24a12 12 0 0 0 24 0M16 24a8 8 0 0 0 16 0M20 24a4 4 0 0 0 8 0" />
            <path d="M36 24a12 12 0 0 0 24 0M40 24a8 8 0 0 0 16 0M44 24a4 4 0 0 0 8 0" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}

type ProductCardProps = {
  product: Product;
  index: number;
  saved: boolean;
  featured?: boolean;
  highlighted?: boolean;
  onTogglePick: (product: Product) => void;
};

function ProductCard({ product, index, saved, featured = false, highlighted = false, onTogglePick }: ProductCardProps) {
  const imageSrc = resolveImageUrl(product.image_url);
  const tintClass = menuTints[index % menuTints.length];
  return (
    <article
      id={featured ? undefined : `menu-product-${product.id}`}
      className={`customer-menu-product-card menu-product-card group ${tintClass}${highlighted ? " is-highlighted" : ""}`}
    >
      <div className={`customer-menu-product-art menu-product-art ${tintClass}`}>
        {imageSrc ? (
          <img
            src={imageSrc}
            alt={product.name}
            loading={featured ? "eager" : "lazy"}
            decoding="async"
            onError={(event) => fallbackToBackendImage(event.currentTarget, product.image_url)}
          />
        ) : (
          <UtensilsCrossed className="menu-empty-dish" aria-hidden="true" />
        )}
        <span className="menu-product-category">{product.category}</span>
        <button
          type="button"
          className={`menu-heart-button${saved ? " is-saved" : ""}`}
          onClick={() => onTogglePick(product)}
          aria-pressed={saved}
          aria-label={saved ? `Remove ${product.name} from your picks` : `Save ${product.name} to your picks`}
        >
          <Heart aria-hidden="true" />
        </button>
        <span className="customer-menu-price-badge menu-product-price">{money(product.price)}</span>
        {featured && <span className="menu-favorite-badge"><Star aria-hidden="true" fill="currentColor" /> Guest favorite</span>}
      </div>
      <div className="customer-menu-product-panel menu-product-panel">
        <h3 className="menu-product-name">{product.name}</h3>
        <p className="menu-product-description">{product.description ?? "House specialty"}</p>
        {product.is_available === false && <p className="menu-product-unavailable">Unavailable</p>}
        <Link to="/takeout" className="menu-product-order-link">
          Order for pickup <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

export default function Menu() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const searchProductId = searchParams.get("productId");
  const [highlightedProductId, setHighlightedProductId] = useState<string | null>(null);
  const [picks, setPicks] = useState<string[]>(readPicks);
  const [liveMessage, setLiveMessage] = useState("");
  const [activeCategory, setActiveCategory] = useState("All");
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [curtainActive, setCurtainActive] = useState(false);
  const burgerRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const transitionTimer = useRef<number | null>(null);
  const productsQuery = useQuery({
    queryKey: ["customer-menu-products"],
    queryFn: async () => (await api.get<{ products: Product[] }>("/api/products")).data.products,
    retry: 1,
    ...PRODUCT_IMAGE_QUERY_OPTIONS
  });
  const products = productsQuery.data?.length ? productsQuery.data : fallbackProducts;
  const productImageUrls = useMemo(() => {
    return Array.from(
      new Set(products.map((product) => resolveImageUrl(product.image_url)).filter((url): url is string => Boolean(url)))
    );
  }, [products]);
  const guestFavorites = useMemo(() => {
    const availableProducts = products.filter((product) => product.is_available !== false);
    return availableProducts.slice(0, 4);
  }, [products]);
  const grouped = useMemo(() => {
    const categories = Array.from(new Set(products.map((product) => product.category)));
    return categories.map((category) => ({
      category,
      products: products.filter((product) => product.category === category)
    }));
  }, [products]);
  const pickedProducts = useMemo(() => products.filter((product) => picks.includes(product.id)), [products, picks]);
  const beverages = useMemo(() => products.filter((product) => /beverage/i.test(product.category)).slice(0, 3), [products]);
  const visibleGroups = activeCategory === "All" ? grouped : grouped.filter((group) => group.category === activeCategory);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem("customer-theme", theme);
    } catch (error) {
      console.error("Customer theme could not be saved.", error);
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem("katanaMenuPicks", JSON.stringify(picks));
    } catch (error) {
      console.error("Menu picks could not be saved.", error);
    }
  }, [picks]);

  useEffect(() => {
    if (!searchProductId || !products.some((product) => product.id === searchProductId)) return;
    setActiveCategory("All");
    const element = document.getElementById(`menu-product-${searchProductId}`);
    if (!element) return;
    setHighlightedProductId(searchProductId);
    const animationFrame = window.requestAnimationFrame(() => {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    const timeout = window.setTimeout(() => setHighlightedProductId(null), 3000);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.clearTimeout(timeout);
    };
  }, [products, searchProductId]);

  useEffect(() => {
    productImageUrls.forEach((url) => {
      const image = new Image();
      image.decoding = "async";
      image.src = url;
    });
  }, [productImageUrls]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusables = () => drawerRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) ?? [];
    const focusTimer = window.setTimeout(() => focusables()[0]?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setDrawerOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = Array.from(focusables());
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      burgerRef.current?.focus();
    };
  }, [drawerOpen]);

  useEffect(() => () => {
    if (transitionTimer.current !== null) window.clearTimeout(transitionTimer.current);
  }, []);

  function togglePick(product: Product) {
    const removing = picks.includes(product.id);
    setPicks((current) => removing
      ? current.filter((id) => id !== product.id)
      : [...current, product.id]);
    setLiveMessage(removing ? `${product.name} removed from your picks` : `${product.name} saved to your picks`);
  }

  function highlightProduct(product: Product) {
    setActiveCategory("All");
    setHighlightedProductId(product.id);
    window.requestAnimationFrame(() => {
      document.getElementById(`menu-product-${product.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    window.setTimeout(() => setHighlightedProductId((id) => id === product.id ? null : id), 1200);
  }

  function goHome(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    setDrawerOpen(false);
    setCurtainActive(true);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    transitionTimer.current = window.setTimeout(
      () => navigate("/", { state: { menuPageTransition: true } }),
      reducedMotion ? 150 : 720
    );
  }

  function renderPanel(mobile: boolean) {
    return (
      <aside
        ref={mobile ? drawerRef : undefined}
        aria-label="Menu navigation"
        className={`menu-side-panel${mobile ? " menu-side-panel-drawer is-open" : ""}`}
      >
        <WavePattern mobile={mobile} />
        <div className="menu-side-content">
          <div className="menu-side-brand-row">
            <Link to="/" onClick={goHome} className="menu-side-brand">
              <span className="menu-logo-mark"><img src="/images/katana-logo.jpg" alt="" /></span>
              <span>KATANA</span>
            </Link>
            <button
              type="button"
              onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}
              className="menu-theme-button"
              aria-label="Toggle dark mode"
              aria-pressed={theme === "dark"}
            >
              {theme === "dark" ? <SunMedium aria-hidden="true" /> : <MoonStar aria-hidden="true" />}
            </button>
            {mobile && (
              <button type="button" className="menu-close-button" aria-label="Close menu drawer" onClick={() => setDrawerOpen(false)}>
                <X aria-hidden="true" />
              </button>
            )}
          </div>

          <Link to="/" onClick={goHome} className="menu-back-home">
            <ArrowLeft aria-hidden="true" /><span>Back to Home</span>
          </Link>
          <div className="menu-side-actions">
            <Link to="/takeout" onClick={() => setDrawerOpen(false)} className="menu-side-order">
              <ShoppingBag aria-hidden="true" /><span>Order pickup</span><ArrowRight aria-hidden="true" />
            </Link>
            <Link to="/reserve" onClick={() => setDrawerOpen(false)} className="menu-side-reserve">
              <CalendarDays aria-hidden="true" /><span>Reserve a table</span>
            </Link>
          </div>

          <section className="menu-side-section" aria-labelledby={`popular-heading-${mobile ? "mobile" : "desktop"}`}>
            <h2 id={`popular-heading-${mobile ? "mobile" : "desktop"}`} className="menu-side-heading">Popular right now</h2>
            <div className="menu-popular-list">
              {guestFavorites.slice(0, 3).map((product, index) => (
                <button type="button" key={product.id} className="menu-popular-row" onClick={() => {
                  if (mobile) setDrawerOpen(false);
                  highlightProduct(product);
                }}>
                  <span className="menu-rank">{index + 1}</span>
                  <span className="menu-popular-name">{product.name}</span>
                  <span className="menu-popular-price">{money(product.price)}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="menu-side-section menu-picks-section" aria-labelledby={`picks-heading-${mobile ? "mobile" : "desktop"}`}>
            <h2 id={`picks-heading-${mobile ? "mobile" : "desktop"}`} className="menu-side-heading">Your picks</h2>
            {pickedProducts.length === 0 ? (
              <p className="menu-picks-empty">Tap the heart on a dish to save it here.</p>
            ) : (
              <>
                <div className="menu-picks-list">
                  {pickedProducts.map((product) => (
                    <div className="menu-pick-row" key={product.id}>
                      <button type="button" className="menu-pick-product" onClick={() => {
                        if (mobile) setDrawerOpen(false);
                        highlightProduct(product);
                      }}>
                        <span>{product.name}</span><strong>{money(product.price)}</strong>
                      </button>
                      <button type="button" className="menu-remove-pick" aria-label={`Remove ${product.name} from your picks`} onClick={() => togglePick(product)}>
                        <X aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
                <Link to="/takeout" onClick={() => setDrawerOpen(false)} className="menu-order-picks">Order these for pickup <ArrowRight aria-hidden="true" /></Link>
              </>
            )}
          </section>

          <div className="menu-side-contact">
            <div className="menu-contact-row">
              <span className="menu-contact-icon"><MapPin aria-hidden="true" /></span>
              <span>DLU building, Lumiyap Divisoria<br />Zamboanga City, Philippines, 7000</span>
            </div>
            <a href="tel:09052458623" className="menu-contact-row">
              <span className="menu-contact-icon"><Phone aria-hidden="true" /></span>
              <span>Call us<br />0905 245 8623</span>
            </a>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <div className="menu-page">
      <div className="menu-page-decor menu-decor-top" aria-hidden="true" />
      <div className="menu-page-decor menu-decor-left" aria-hidden="true" />
      {renderPanel(false)}
      <div className="menu-mobile-topbar">
        <button
          ref={burgerRef}
          type="button"
          className="menu-burger-button"
          aria-label="Open menu navigation"
          aria-expanded={drawerOpen}
          aria-controls="customer-menu-drawer"
          onClick={() => setDrawerOpen(true)}
        >
          <MenuIcon aria-hidden="true" />
        </button>
        <span className="menu-mobile-title">Menu</span>
      </div>
      {drawerOpen && (
        <>
          <button type="button" className="menu-drawer-backdrop" aria-label="Close menu navigation" onClick={() => setDrawerOpen(false)} />
          <div id="customer-menu-drawer">{renderPanel(true)}</div>
        </>
      )}
      <main className="menu-main">
        <div className="menu-main-inner">
          <section className="menu-hero">
            <div className="menu-hero-copy">
              <p className="menu-hero-eyebrow"><Sparkles aria-hidden="true" /> Katana Sushi</p>
              <h1>Discover your next favorite bite</h1>
              <p className="menu-hero-description">Browse refreshing rolls, nigiri favorites, and chef-made specials crafted for every craving and celebration.</p>
              <div className="menu-hero-shortcuts" aria-label="Jump to a category">
                {grouped.slice(0, 4).map((group) => (
                  <button type="button" key={group.category} onClick={() => {
                    setActiveCategory(group.category);
                    document.getElementById(`menu-category-${group.category}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}>
                    {group.category}
                  </button>
                ))}
              </div>
            </div>
            <div className="menu-hero-art-wrap">
              <img src="/images/Menu-head.png" alt="Katana Sushi menu showcase" className="menu-hero-art" decoding="async" />
              <span className="menu-fresh-pill">Made fresh daily</span>
            </div>
            <span className="menu-hero-orb menu-hero-orb-one" aria-hidden="true" />
            <span className="menu-hero-orb menu-hero-orb-two" aria-hidden="true" />
          </section>

          <section className="menu-featured">
            <div className="menu-featured-heading">
              <div>
                <p className="menu-section-eyebrow"><Star aria-hidden="true" fill="currentColor" /> Featured</p>
                <h2>Guest Favorites</h2>
                <span className="menu-title-accent" />
              </div>
              <p>A curated selection of our most-loved dishes, chosen for their bold flavors and crowd-pleasing appeal.</p>
            </div>
            <div className="menu-product-grid menu-featured-grid">
              {guestFavorites.map((product, index) => (
                <ProductCard key={product.id} product={product} index={index} featured saved={picks.includes(product.id)} onTogglePick={togglePick} />
              ))}
            </div>
          </section>

          <nav className="menu-category-bar" aria-label="Menu categories">
            <button type="button" className={`menu-category-chip${activeCategory === "All" ? " is-active" : ""}`} onClick={() => setActiveCategory("All")}>
              All <span>{products.length}</span>
            </button>
            {grouped.map((group) => (
              <button
                type="button"
                key={group.category}
                className={`menu-category-chip${activeCategory === group.category ? " is-active" : ""}`}
                onClick={() => setActiveCategory(group.category)}
              >
                {group.category} <span>{group.products.length}</span>
              </button>
            ))}
          </nav>

          <div className="menu-category-sections">
            {visibleGroups.map((group, groupIndex) => (
              <section key={group.category} id={`menu-category-${group.category}`} className="menu-category-section">
                <div className="menu-category-heading">
                  <span className="menu-category-marker" />
                  <h2>{group.category}</h2>
                  <span className={`menu-count-pill menu-count-${groupIndex % 3}`}>
                    {group.products.length} {group.products.length === 1 ? "item" : "items"}
                  </span>
                </div>
                <div className="menu-product-grid">
                  {group.products.map((product, index) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      index={index}
                      saved={picks.includes(product.id)}
                      highlighted={highlightedProductId === product.id}
                      onTogglePick={togglePick}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>

          <section className="menu-promo">
            <div className="menu-promo-copy">
              <p className="menu-promo-eyebrow">Pair it</p>
              <h2>Rolls taste better with a cold drink</h2>
              {beverages.length > 0 && (
                <p>{beverages.map((product) => `${product.name} ${money(product.price)}`).join(" · ")}</p>
              )}
            </div>
            <div className="menu-promo-actions">
              <Link to="/takeout">Order pickup</Link>
              <Link to="/reserve">Reserve a table</Link>
            </div>
            <span className="menu-promo-orb" aria-hidden="true" />
          </section>
        </div>
      </main>
      <div className="menu-live-region" aria-live="polite" aria-atomic="true">{liveMessage}</div>
      {curtainActive && (
        <div className={`menu-home-curtain${window.matchMedia("(prefers-reduced-motion: reduce)").matches ? " is-reduced" : ""}`} role="status" aria-live="polite">
          <span className="menu-curtain-orb" aria-hidden="true" />
          <div className="menu-curtain-content">
            <span className="menu-curtain-logo"><img src="/images/katana-logo.jpg" alt="" /></span>
            <p>Heading home…</p>
            <div className="menu-curtain-track"><span>🍣</span></div>
            <div className="menu-curtain-progress"><span /></div>
          </div>
        </div>
      )}
    </div>
  );
}
