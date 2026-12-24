import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { HTMLAttributes, ReactElement, ReactNode, RefObject } from 'react';
import { MOTION_MS, reducedMotion, Presence, usePresencePhase, useReducedMotion } from './Motion';

function heightMotion(outer: HTMLElement, from: number, to: number): void {
  const running = outer.getAnimations();
  const start = running.length ? outer.offsetHeight : from;
  running.forEach((animation) => animation.cancel());
  if (Math.abs(start - to) < 1 || reducedMotion()) return;
  outer.animate([{ height: `${start}px` }, { height: `${to}px` }], {
    duration: MOTION_MS,
    easing: 'cubic-bezier(.22,1,.36,1)',
  });
}

/** Observe natural inner height, leaving outer height automatic after each transition. */
export function useAutoHeight(
  outer: RefObject<HTMLElement | null>,
  inner: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    const frame = outer.current;
    const content = inner.current;
    if (!frame || !content) return;
    let previous = content.offsetHeight;
    const observer = new ResizeObserver(() => {
      const next = content.offsetHeight;
      heightMotion(frame, previous, next);
      previous = next;
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
      frame.getAnimations().forEach((animation) => animation.cancel());
    };
  }, [outer, inner]);
}

export function ContentTransition({
  identity,
  children,
  className = '',
  scroll = false,
  label,
  onCommit,
}: {
  identity: string;
  children: ReactNode;
  className?: string;
  scroll?: boolean;
  label?: string;
  onCommit?: (identity: string) => void;
}) {
  const committed = useRef(onCommit);
  const reduced = useReducedMotion();
  committed.current = onCommit;
  const [visible, setVisible] = useState({ identity, node: children });
  const [leaving, setLeaving] = useState(false);
  const latest = useRef({ identity, node: children });
  const lastVisible = useRef(children);
  if (visible.identity === identity) lastVisible.current = children;
  latest.current = { identity, node: children };
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  const restoreTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(restoreTimer.current), []);
  useAutoHeight(outer, inner);
  useLayoutEffect(() => {
    if (identity === visible.identity) {
      setLeaving(false);
      committed.current?.(identity);
      return;
    }
    const container = scroll ? outer.current?.closest<HTMLElement>('.map-panel-card-body') : null;
    if (container) positions.current.set(visible.identity, container.scrollTop);
    const returnFocus = outer.current?.contains(document.activeElement) ?? false;
    setLeaving(true);
    const timer = window.setTimeout(
      () => {
        const next = latest.current;
        setVisible(next);
        setLeaving(false);
        requestAnimationFrame(() => {
          if (latest.current.identity !== next.identity) return;
          if (container) {
            const position = positions.current.get(next.identity) ?? 0;
            const frame = outer.current;
            // A height transition must not clamp a restored deep catalog scroll position.
            if (frame && position > 0) {
              frame.style.minHeight = `${position + container.clientHeight}px`;
              window.clearTimeout(restoreTimer.current);
              restoreTimer.current = window.setTimeout(
                () => {
                  frame.style.minHeight = '';
                },
                reducedMotion() ? 0 : MOTION_MS,
              );
            }
            container.scrollTop = position;
          }
          if (returnFocus && !document.querySelector('dialog[open]'))
            outer.current?.focus({ preventScroll: true });
        });
      },
      reducedMotion() ? 0 : MOTION_MS / 2,
    );
    return () => window.clearTimeout(timer);
  }, [identity, visible.identity, scroll, reduced]);
  return (
    <div
      ref={outer}
      className={`content-transition ${className}`}
      tabIndex={-1}
      role={label ? 'group' : undefined}
      aria-label={label}
      data-content-key={visible.identity}
    >
      <div
        ref={inner}
        className="content-transition-inner"
        data-phase={leaving ? 'exit' : 'enter'}
        inert={leaving}
        aria-hidden={leaving || undefined}
      >
        <div key={visible.identity} className="content-transition-surface">
          {visible.identity === identity ? children : lastVisible.current}
        </div>
      </div>
    </div>
  );
}

interface MotionItemProps extends HTMLAttributes<HTMLElement> {
  'data-motion-key'?: string;
  'data-exiting'?: boolean;
  inert?: boolean;
  disabled?: boolean;
}
function disabledControls(children: ReactNode): ReactNode {
  return Children.map(children, (child) => {
    if (!isValidElement<MotionItemProps>(child)) return child;
    const control =
      typeof child.type === 'string' &&
      ['input', 'select', 'textarea', 'button', 'fieldset'].includes(child.type);
    return cloneElement(child, {
      ...(control ? { disabled: true } : {}),
      children: disabledControls(child.props.children),
    });
  });
}
function keyedChildren(children: ReactNode): ReactElement<MotionItemProps>[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<MotionItemProps>(child)) return [];
    return child.type === Fragment ? keyedChildren(child.props.children) : [child];
  });
}

/** Collapsing feedback retains its message while exiting and cannot retain interactive focus. */
export function Reveal({
  show,
  children,
  className = '',
}: {
  show: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Presence show={show}>
      <RevealSurface className={className}>{children}</RevealSurface>
    </Presence>
  );
}
function RevealSurface({ children, className }: { children: ReactNode; className: string }) {
  const phase = usePresencePhase();
  return (
    <div className={`motion-reveal ${className}`} data-phase={phase}>
      <div className="motion-reveal-inner">{children}</div>
    </div>
  );
}

/** Draw attention to a calculated date without taking focus or disabling manual corrections. */
export function useAutofillFeedback(value: string) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!value || reducedMotion()) return;
    const animation = input.current?.animate(
      [
        { boxShadow: '0 0 0 3px #008f9638', backgroundColor: '#e9f6f4' },
        { boxShadow: '0 0 0 0 transparent', backgroundColor: 'transparent' },
      ],
      { duration: 650, easing: 'ease-out' },
    );
    return () => animation?.cancel();
  }, [value]);
  return input;
}

/** Preserve header anchor positions when the surrounding page changes positioning context. */
export function useFlipAnchors(identity: string) {
  const root = useRef<HTMLElement>(null);
  const previous = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const next = new Map<string, DOMRect>();
    root.current?.querySelectorAll<HTMLElement>('[data-motion-anchor]').forEach((element) => {
      const key = element.dataset.motionAnchor ?? '';
      const before = previous.current.get(key);
      const running = element.getAnimations();
      const [translateX, translateY] = getComputedStyle(element).translate.split(' ');
      const width = element.offsetWidth;
      running.forEach((animation) => animation.cancel());
      const bounds = element.getBoundingClientRect();
      if (before && !reducedMotion()) {
        element.animate(
          [
            {
              translate: `${before.x + (parseFloat(translateX) || 0) - bounds.x}px ${before.y + (parseFloat(translateY) || 0) - bounds.y}px`,
              width: `${running.length ? width : before.width}px`,
            },
            { translate: '0 0', width: `${bounds.width}px` },
          ],
          { duration: MOTION_MS, easing: 'cubic-bezier(.22,1,.36,1)' },
        );
      }
      next.set(key, bounds);
    });
    previous.current = next;
  }, [identity]);
  return root;
}

/** Stable keys retain removed rows; native FLIP moves surviving rows to their new positions. */
export function MotionList({
  children,
  className = '',
  as = 'div',
  label,
}: {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'ul';
  label?: string;
}) {
  const reduced = useReducedMotion();
  const current = keyedChildren(children);
  const signature = current.map((child) => String(child.key)).join('|');
  const keys = new Set(current.map((child) => child.key));
  const [retained, setRetained] = useState(current);
  const latest = useRef(current);
  latest.current = current;
  const shown = [...current];
  retained.forEach((child, index) => {
    if (!keys.has(child.key)) shown.splice(Math.min(index, shown.length), 0, child);
  });
  const frame = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLElement>(null);
  const positions = useRef(new Map<string, { x: number; y: number }>());
  useAutoHeight(frame, list);
  useLayoutEffect(() => {
    setRetained(shown);
    const timer = window.setTimeout(
      () => setRetained(latest.current),
      reducedMotion() ? 0 : MOTION_MS,
    );
    return () => window.clearTimeout(timer);
    // The key signature drives retention; content updates render live without restarting exits.
  }, [signature, reduced]);
  useLayoutEffect(() => {
    const next = new Map<string, { x: number; y: number }>();
    for (const element of Array.from(list.current?.children ?? [])) {
      if (!(element instanceof HTMLElement)) continue;
      const key = element.dataset.motionKey;
      if (!key) continue;
      const position = { x: element.offsetLeft, y: element.offsetTop };
      const previous = positions.current.get(key);
      const bounds = element.getBoundingClientRect();
      const onScreen =
        bounds.bottom > 0 && bounds.top < window.innerHeight && !element.closest('[inert]');
      if (
        !previous &&
        !reducedMotion() &&
        onScreen &&
        getComputedStyle(element).animationName === 'none'
      )
        element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION_MS, easing: 'ease' });
      if (previous && !reducedMotion()) {
        const differenceX = previous.x - position.x,
          differenceY = previous.y - position.y;
        if (Math.abs(differenceX) > 1 || Math.abs(differenceY) > 1) {
          const [translateX, translateY] = getComputedStyle(element).translate.split(' ');
          const x = differenceX + (parseFloat(translateX) || 0),
            y = differenceY + (parseFloat(translateY) || 0);
          element.getAnimations().forEach((animation) => {
            if (
              animation.effect instanceof KeyframeEffect &&
              animation.effect.getKeyframes().some((frame) => 'translate' in frame)
            )
              animation.cancel();
          });
          element.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], {
            duration: MOTION_MS,
            easing: 'cubic-bezier(.22,1,.36,1)',
          });
        }
      }
      next.set(key, position);
    }
    positions.current = next;
  });
  const Surface = as;
  return (
    <div className="motion-list-frame" ref={frame}>
      <Surface
        className={className}
        ref={(element: HTMLElement | null) => {
          list.current = element;
        }}
        aria-label={label}
        data-motion-list="true"
      >
        {shown.map((child) =>
          cloneElement(child, {
            className: `${child.props.className ?? ''} motion-item`,
            'data-motion-key': String(child.key),
            'data-exiting': !keys.has(child.key),
            inert: !keys.has(child.key) || child.props.inert,
            'aria-hidden': !keys.has(child.key) || child.props['aria-hidden'],
            ...(!keys.has(child.key) ? { children: disabledControls(child.props.children) } : {}),
          }),
        )}
      </Surface>
    </div>
  );
}

export function AnimatedNumber({ value, pad = 0 }: { value: number; pad?: number }) {
  const reduced = useReducedMotion();
  const [displayed, setDisplayed] = useState(value);
  const current = useRef(value);
  useEffect(() => {
    if (reducedMotion()) {
      current.current = value;
      setDisplayed(value);
      return;
    }
    const start = current.current;
    const time = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - time) / MOTION_MS);
      current.current = Math.round(start + (value - start) * (1 - Math.pow(1 - progress, 3)));
      setDisplayed(current.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced]);
  return (
    <span aria-label={String(value)}>
      <span aria-hidden="true">{String(displayed).padStart(pad, '0')}</span>
    </span>
  );
}

export function MotionTabs({
  children,
  className = '',
  variant = 'pill',
  ...attributes
}: HTMLAttributes<HTMLDivElement> & { variant?: 'pill' | 'line' }) {
  const rail = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const update = () => {
      const active = rail.current?.querySelector<HTMLButtonElement>(
        'button[aria-selected="true"], button[aria-pressed="true"]',
      );
      const marker = indicator.current;
      if (!active || !marker) return;
      marker.hidden = active.offsetWidth === 0;
      marker.style.width = `${active.offsetWidth}px`;
      marker.style.height = `${variant === 'line' ? 2 : active.offsetHeight}px`;
      marker.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop + (variant === 'line' ? active.offsetHeight - 2 : 0)}px)`;
    };
    update();
    const observer = new ResizeObserver(update);
    if (rail.current) observer.observe(rail.current);
    return () => observer.disconnect();
  });
  return (
    <div
      {...attributes}
      className={`${className} motion-tab-rail`}
      ref={rail}
      data-tab-variant={variant}
    >
      <span className="tab-indicator" ref={indicator} aria-hidden="true" />
      {children}
    </div>
  );
}
