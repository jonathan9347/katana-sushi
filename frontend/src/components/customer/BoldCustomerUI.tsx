import type { CSSProperties, ImgHTMLAttributes, ReactNode } from "react";
import { ArrowRight, Heart, Star, UtensilsCrossed } from "lucide-react";
import { Link } from "react-router-dom";

export type CustomerMenuProduct = {
  id: string;
  name: string;
  category: string;
  price: string | number;
  description?: string | null;
  image_url?: string | null;
  is_available?: boolean;
};

export function formatCustomerPrice(value: string | number) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 0,
  }).format(Number(value));
}

export function CustomerWaveMark({ className = "" }: { className?: string }) {
  return (
    <svg className={`bold-wave-mark ${className}`} viewBox="0 0 220 34" fill="none" aria-hidden="true">
      <path d="M1 17c13-14 25-14 38 0s25 14 38 0 25-14 38 0 25 14 38 0 25 14 38 0 25-14 38 0" />
      <path d="M1 27c13-14 25-14 38 0s25 14 38 0 25-14 38 0 25 14 38 0 25 14 38 0 25-14 38 0" />
    </svg>
  );
}

export function CustomerEyebrow({ children, light = false }: { children: ReactNode; light?: boolean }) {
  return <p className={`bold-eyebrow${light ? " is-light" : ""}`}>{children}</p>;
}

export function EditorialHero({
  image,
  imageAlt,
  eyebrow,
  heading,
  description,
  caption,
  className = "",
  children,
}: {
  image: string;
  imageAlt: string;
  eyebrow: ReactNode;
  heading: ReactNode;
  description: ReactNode;
  caption: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section className={`bold-editorial-hero ${className}`} aria-label={typeof heading === "string" ? heading : undefined}>
      <img
        key={image}
        className="bold-editorial-hero__image"
        src={image}
        alt={imageAlt}
        loading="eager"
        decoding="async"
      />
      <div className="bold-editorial-hero__shade" aria-hidden="true" />
      <div className="bold-editorial-hero__content">
        <CustomerEyebrow light>{eyebrow}</CustomerEyebrow>
        <h1 className="bold-editorial-hero__title">{heading}</h1>
        <p className="bold-editorial-hero__description">{description}</p>
        {children}
      </div>
      <div className="bold-editorial-hero__caption">
        <span>{caption}</span>
        <CustomerWaveMark />
      </div>
    </section>
  );
}

export function CustomerSectionHeading({
  eyebrow,
  title,
  description,
  align = "left",
  children,
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  align?: "left" | "center";
  children?: ReactNode;
}) {
  return (
    <div className={`bold-section-heading is-${align}`}>
      <div>
        <CustomerEyebrow>{eyebrow}</CustomerEyebrow>
        <h2>{title}</h2>
        {description && <p className="bold-section-heading__description">{description}</p>}
      </div>
      {children}
    </div>
  );
}

export function EditorialActionCard({
  to,
  image,
  imageAlt,
  index,
  eyebrow,
  title,
  description,
  steps,
  action,
}: {
  to: string;
  image: string;
  imageAlt: string;
  index: string;
  eyebrow: string;
  title: string;
  description: string;
  steps: string[];
  action: string;
}) {
  return (
    <Link to={to} className="bold-action-card bold-reveal">
      <img src={image} alt={imageAlt} loading="lazy" decoding="async" />
      <span className="bold-action-card__shade" aria-hidden="true" />
      <span className="bold-action-card__index">{index} / {eyebrow}</span>
      <span className="bold-action-card__body">
        <strong>{title}</strong>
        <span className="bold-action-card__description">{description}</span>
        <span className="bold-action-card__steps">
          {steps.map((step) => <span key={step}>{step}</span>)}
        </span>
        <span className="bold-action-card__link">{action}<ArrowRight size={17} aria-hidden="true" /></span>
      </span>
    </Link>
  );
}

export function CustomerProductCard({
  product,
  index,
  saved,
  featured = false,
  highlighted = false,
  onTogglePick,
  onImageError,
}: {
  product: CustomerMenuProduct;
  index: number;
  saved: boolean;
  featured?: boolean;
  highlighted?: boolean;
  onTogglePick: (product: CustomerMenuProduct) => void;
  onImageError?: ImgHTMLAttributes<HTMLImageElement>["onError"];
}) {
  const image = product.image_url;
  const revealStyle = { "--bold-reveal-delay": `${Math.min(index, 5) * 28}ms` } as CSSProperties;

  return (
    <article
      id={featured ? undefined : `menu-product-${product.id}`}
      className={`bold-product-card bold-reveal${highlighted ? " is-highlighted" : ""}`}
      style={revealStyle}
    >
      <div className="bold-product-card__art menu-product-art">
        {image ? (
          <img
            src={image}
            alt={product.name}
            loading={featured && index === 0 ? "eager" : "lazy"}
            decoding="async"
            onError={onImageError}
          />
        ) : (
          <UtensilsCrossed className="bold-product-card__placeholder" aria-hidden="true" />
        )}
        <span className="bold-product-card__category">{product.category}</span>
        <button
          type="button"
          className={`bold-product-card__favorite${saved ? " is-saved" : ""}`}
          onClick={() => onTogglePick(product)}
          aria-pressed={saved}
          aria-label={saved ? `Remove ${product.name} from your picks` : `Save ${product.name} to your picks`}
        >
          <Heart aria-hidden="true" />
        </button>
        <span className="bold-product-card__price">{formatCustomerPrice(product.price)}</span>
        {featured && (
          <span className="bold-product-card__featured">
            <Star aria-hidden="true" fill="currentColor" /> Guest favorite
          </span>
        )}
      </div>
      <div className="bold-product-card__body">
        <div className="bold-product-card__copy">
          <h3>{product.name}</h3>
          <p>{product.description ?? "House specialty"}</p>
          {product.is_available === false && <p className="bold-product-card__unavailable">Unavailable</p>}
        </div>
        <Link to="/takeout" className="bold-product-card__order">
          Order for pickup <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
