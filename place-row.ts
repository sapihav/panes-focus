// Which composer footers show Focus's machine and folder controls now.
import { type RefObject, useLayoutEffect, useState } from "react";

const shown = new Set<Element>();
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

/** Says that `ref`'s controls stand in for Roam's location icon while `on`. */
export function useReplacesIcon(
  ref: RefObject<Element | null>,
  on: boolean,
): void {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!on || !element) return;
    shown.add(element);
    tell();
    return () => {
      shown.delete(element);
      tell();
    };
  }, [ref, on]);
}

/**
 * Whether such controls stand in the composer footer around `ref`. Roam hands
 * a footer no session, and may fold a part into its More menu or leave it out.
 * So this looks at the row itself (`data-composer-footer`, Roam's
 * own attribute) and answers no whenever it can't tell. The icon then stays.
 */
export function useIconReplaced(ref: RefObject<Element | null>): boolean {
  const [replaced, setReplaced] = useState(false);
  useLayoutEffect(() => {
    const look = () => {
      const row = ref.current?.closest("[data-composer-footer]");
      setReplaced(!!row && [...shown].some((each) => row.contains(each)));
    };
    look();
    listeners.add(look);
    return () => {
      listeners.delete(look);
    };
  }, [ref]);
  return replaced;
}
