import { useEffect, useRef } from "react";

export interface UseDynamicWarningFocusOptions {
  /** Restore previous focus on deactivation or unmount. Defaults to true. */
  restoreOnUnmount?: boolean;
  /** Called after activation focus; callback changes do not retrigger it. */
  onFocusMoved?: (target: HTMLElement) => void;
}

/**
 * Focuses the warning on activation and restores the previous focus on
 * deactivation or unmount. The latest callback is called only on activation.
 */
export function useDynamicWarningFocus<T extends HTMLElement>(
  active: boolean,
  options: UseDynamicWarningFocusOptions = {}
): React.RefObject<T | null> {
  const ref = useRef<T>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const { restoreOnUnmount = true, onFocusMoved } = options;
  const onFocusMovedRef = useRef(onFocusMoved);

  useEffect(() => {
    onFocusMovedRef.current = onFocusMoved;
  }, [onFocusMoved]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const node = ref.current;
    if (!node) {
      return;
    }

    previousFocusRef.current =
      (document.activeElement as HTMLElement | null) ?? null;

    const hadExplicitTabIndex = node.hasAttribute("tabindex");
    if (!hadExplicitTabIndex) {
      node.setAttribute("tabindex", "-1");
    }

    try {
      node.focus({ preventScroll: true });
    } catch {
      node.focus();
    }
    onFocusMovedRef.current?.(node);

    return () => {
      if (!hadExplicitTabIndex) {
        node.removeAttribute("tabindex");
      }
      if (!restoreOnUnmount) {
        return;
      }
      const previous = previousFocusRef.current;
      if (previous && document.contains(previous)) {
        try {
          previous.focus({ preventScroll: true });
        } catch {
          previous.focus();
        }
      }
    };
  }, [active, restoreOnUnmount]);

  return ref;
}

export default useDynamicWarningFocus;
