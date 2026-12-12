import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";

type MotionListProps = HTMLAttributes<HTMLDivElement>;

export function MotionList({ className = "", ...props }: MotionListProps) {
  return <div className={`motion-list ${className}`} {...props} />;
}

export function MotionCard({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`motion-card ${className}`} {...props} />;
}

type MotionNumberProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
  value: string | number;
  children?: ReactNode;
};

export function MotionNumber({ value, children, className = "", ...props }: MotionNumberProps) {
  const previousValue = useRef(value);
  const initialized = useRef(false);
  const [changed, setChanged] = useState(false);

  useEffect(() => {
    if (!initialized.current) {
      initialized.current = true;
      previousValue.current = value;
      return;
    }
    if (Object.is(previousValue.current, value)) return;

    previousValue.current = value;
    setChanged(true);
    const duration = getComputedStyle(document.documentElement).getPropertyValue("--motion-number").trim();
    const parsedDuration = Number.parseFloat(duration);
    const timeout = duration.endsWith("ms") ? parsedDuration : parsedDuration * 1000;
    const timer = window.setTimeout(() => setChanged(false), Number.isFinite(timeout) ? timeout : 220);
    return () => window.clearTimeout(timer);
  }, [value]);

  return (
    <span className={`motion-number${changed ? " is-changing" : ""} ${className}`} {...props}>
      {children ?? value}
    </span>
  );
}
