import { useEffect, useState } from 'react';

/**
 * Reactive compact/mobile viewport detector for Gauss Board.
 * Activates on phones (<= 820px width) and short landscape phones (<= 500px height & <= 960px width).
 * Also syncs `data-compact="true"` on <html> and `--gb-vvh` from VisualViewport so soft keyboards
 * on iOS Safari & Android Chrome never occlude bottom toolbars or modal inputs.
 */
function checkIsCompact(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window.innerWidth;
  const h = window.innerHeight;
  return w <= 820 || (h <= 500 && w <= 960);
}

export function useCompactViewport(): boolean {
  const [compact, setCompact] = useState<boolean>(checkIsCompact);

  useEffect(() => {
    const sync = () => {
      const next = checkIsCompact();
      setCompact(next);
      const root = document.documentElement;
      if (next) {
        root.setAttribute('data-compact', 'true');
      } else {
        root.removeAttribute('data-compact');
      }
      const vvh = window.visualViewport?.height ?? window.innerHeight;
      root.style.setProperty('--gb-vvh', `${Math.round(vvh)}px`);
    };

    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    window.visualViewport?.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      window.visualViewport?.removeEventListener('resize', sync);
    };
  }, []);

  return compact;
}
