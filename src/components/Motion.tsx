import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

export const MOTION_MS = 220;
export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
export function useReducedMotion(): boolean {
  return useSyncExternalStore((listener) => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, reducedMotion);
}

/** Live preference changes finish native animations instead of leaving a half-transitioned UI. */
export function MotionPolicy() {
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!reduced) return;
    document.getAnimations().forEach((animation) => {
      try {
        animation.finish();
      } catch {
        animation.cancel();
      }
    });
  }, [reduced]);
  return null;
}

/** Lock interaction immediately, but avoid flashing a loading overlay for fast requests. */
export function useDelayedIndicator(active: boolean, delay = 160): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [active, delay]);
  return active && visible;
}

const PresencePhase = createContext<'enter' | 'exit'>('enter');
export function usePresencePhase() {
  return useContext(PresencePhase);
}

/** Retain exiting content until its animation finishes; exiting controls are inert. */
export function Presence({
  show,
  children,
  className = '',
}: {
  show: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [retained, setRetained] = useState(show);
  const reduced = useReducedMotion();
  const last = useRef(children);
  if (show) last.current = children;
  useEffect(() => {
    if (show) {
      setRetained(true);
      return;
    }
    const timer = window.setTimeout(() => setRetained(false), reduced ? 0 : MOTION_MS);
    return () => window.clearTimeout(timer);
  }, [show, reduced]);
  if (!show && !retained) return null;
  return (
    <PresencePhase.Provider value={show ? 'enter' : 'exit'}>
      <div
        className={`motion-presence ${className}`}
        data-phase={show ? 'enter' : 'exit'}
        inert={!show}
        aria-hidden={!show || undefined}
      >
        {show ? children : last.current}
      </div>
    </PresencePhase.Provider>
  );
}

export function LoadingState({ label, compact = false }: { label: string; compact?: boolean }) {
  return (
    <div className={`loading-state${compact ? ' compact' : ''}`} role="status">
      <span className="loading-orbit" aria-hidden="true" />
      <span>{label}</span>
      {!compact && (
        <div className="loading-skeleton" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      )}
    </div>
  );
}
