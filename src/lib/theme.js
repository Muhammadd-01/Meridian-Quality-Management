import { useCallback, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import useLocalStorage from '../hooks/useLocalStorage';

/**
 * Appearance preferences, stored in this browser only.
 *  - colour mode: 'light' | 'dark' | 'system' → `data-theme` on <html>
 *    (index.html applies it before first paint to avoid a flash)
 *  - sidebar style: 'spruce' (dark reference sidebar) | 'light'
 *
 * Switching mode is animated: the new theme spreads out in a circle from the
 * theme button (View Transitions API). Browsers without it get a smooth colour
 * crossfade, and reduce-motion switches instantly.
 */
export const COLOR_MODE_KEY = 'meridian-color-mode';
export const SIDEBAR_STYLE_KEY = 'meridian-theme-v2';

const systemQuery = () => (typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null);

const resolveMode = (mode, systemDark) =>
  (mode === 'system' ? (systemDark ? 'dark' : 'light') : mode === 'dark' ? 'dark' : 'light');

const reducedMotion = () =>
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  || document.documentElement.classList.contains('reduce-motion');

let fadeTimer = 0;

/** Smooth colour crossfade for theme changes the View Transition cannot cover. */
function fadeColors(apply) {
  const root = document.documentElement;
  root.classList.add('theme-fade');
  apply();
  clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => root.classList.remove('theme-fade'), 700);
}

/**
 * Runs `apply` (which must change the theme synchronously) with an animated
 * transition. `origin` is the viewport point the new theme grows from.
 */
export function animateThemeChange(apply, origin) {
  if (typeof document === 'undefined' || reducedMotion()) {
    apply();
    return;
  }
  const root = document.documentElement;
  if (typeof document.startViewTransition !== 'function') {
    fadeColors(apply);
    return;
  }
  const x = origin?.x ?? window.innerWidth / 2;
  const y = origin?.y ?? 0;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.classList.add('theme-vt');
  let transition;
  try {
    transition = document.startViewTransition(apply);
  } catch {
    root.classList.remove('theme-vt');
    fadeColors(apply);
    return;
  }
  transition.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 800, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    })
    .catch(() => {});
  transition.finished.finally(() => root.classList.remove('theme-vt'));
}

export function useColorMode() {
  const [mode, setMode] = useLocalStorage(COLOR_MODE_KEY, 'light');
  const [systemDark, setSystemDark] = useState(() => !!systemQuery()?.matches);

  useEffect(() => {
    const mq = systemQuery();
    if (!mq) return undefined;
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const resolved = resolveMode(mode, systemDark);

  useEffect(() => {
    const root = document.documentElement;
    if (root.getAttribute('data-theme') === resolved) return;
    // Changes that did not come through switchMode (system setting, another
    // tab) still fade smoothly instead of snapping.
    if (root.hasAttribute('data-theme') && !reducedMotion()) fadeColors(() => root.setAttribute('data-theme', resolved));
    else root.setAttribute('data-theme', resolved);
  }, [resolved]);

  /**
   * Animated mode change. `origin` = { x, y } in viewport pixels;
   * `alongside` runs inside the same update (e.g. closing the menu) so it is
   * part of the new frame rather than flashing during the transition.
   */
  const switchMode = useCallback((next, { origin, alongside } = {}) => {
    const target = resolveMode(next, systemDark);
    if (target === document.documentElement.getAttribute('data-theme')) {
      setMode(next);
      alongside?.();
      return;
    }
    animateThemeChange(() => {
      // Attribute first, so the effect above sees it already applied and does
      // not start its own colour fade on top of this transition.
      document.documentElement.setAttribute('data-theme', target);
      flushSync(() => {
        setMode(next);
        alongside?.();
      });
    }, origin);
  }, [setMode, systemDark]);

  return useMemo(() => ({ mode, resolved, setMode, switchMode }), [mode, resolved, setMode, switchMode]);
}

export function useSidebarStyle() {
  return useLocalStorage(SIDEBAR_STYLE_KEY, 'spruce');
}
