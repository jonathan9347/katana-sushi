import type { KeyboardEvent } from "react";

export function blurPosInputOnEnter(
  event: KeyboardEvent<HTMLInputElement>,
  onEnter?: (event: KeyboardEvent<HTMLInputElement>) => void
) {
  if (event.key !== "Enter") return;
  const form = event.currentTarget.form;
  event.preventDefault();
  event.currentTarget.blur();
  form?.requestSubmit();
  onEnter?.(event);
}
