import type { HTMLAttributes } from "react";

type SkeletonProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  rows?: number;
  label?: string;
  rowClassName?: string;
};

export function Skeleton({
  rows = 1,
  label = "Loading",
  rowClassName = "",
  className = "",
  ...props
}: SkeletonProps) {
  return (
    <div className={`ui-skeleton ${className}`} role="status" aria-label={label} {...props}>
      {Array.from({ length: Math.max(0, rows) }, (_, index) => (
        <div key={index} className={`ui-skeleton__line ${rowClassName}`} aria-hidden="true" />
      ))}
    </div>
  );
}
