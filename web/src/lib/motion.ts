import { useMediaQuery } from '../hooks';

/* M11-T05 mandates respecting reduced motion: every chart/CSS animation must
 * check this hook (reactive to OS-level changes, not just first render).
 * CSS-only micro-motion uses the equivalent `motion-reduce:` tailwind guards. */

export function usePrefersReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}
