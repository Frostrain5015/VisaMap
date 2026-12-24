import { cloneElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { HTMLAttributes, KeyboardEvent, ReactElement } from 'react';
import { MOTION_MS, reducedMotion } from './Motion';

const ESTIMATED_ROW_HEIGHT = 116;
const OVERSCAN = 4;
export interface WindowMeasurements {
  width: number;
  heights: Map<string, number>;
}
function rowAt(offsets: number[], position: number): number {
  let low = 0,
    high = offsets.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (offsets[middle] <= position) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Variable-height catalog window, with full-list keyboard navigation and list semantics. */
export default function WindowedList<T>({
  items,
  itemKey,
  renderItem,
  measurements,
}: {
  measurements: WindowMeasurements;
  items: readonly T[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => ReactElement<HTMLAttributes<HTMLElement>>;
}) {
  const root = useRef<HTMLDivElement>(null);
  const heights = measurements.heights;
  const [revision, setRevision] = useState(0);
  const [range, setRange] = useState({ start: 0, end: Math.min(12, items.length) });
  const signature = items.map(itemKey).join('|');
  const offsets = useMemo(() => {
    const values = [0];
    for (const item of items)
      values.push(values[values.length - 1] + (heights.get(itemKey(item)) ?? ESTIMATED_ROW_HEIGHT));
    return values;
  }, [signature, revision]);
  const current = useRef({ offsets, count: items.length });
  current.current = { offsets, count: items.length };
  const focusFrame = useRef(0);
  const pinTimer = useRef(0);
  const pinned = useRef<{ element: HTMLElement; minHeight: string }[]>([]);
  const releasePins = () => {
    window.clearTimeout(pinTimer.current);
    pinned.current.forEach(({ element, minHeight }) => {
      element.style.minHeight = minHeight;
    });
    pinned.current = [];
  };
  useEffect(() => () => releasePins(), []);
  const update = useRef<() => void>(() => undefined);

  useLayoutEffect(() => {
    const frame = root.current;
    const scroller = frame?.closest<HTMLElement>('.map-panel-card-body');
    if (!frame || !scroller) return;
    if (measurements.width !== frame.clientWidth) {
      measurements.width = frame.clientWidth;
      heights.clear();
      setRevision((value) => value + 1);
    }
    let animationFrame = 0;
    const measureWindow = () => {
      const position = Math.max(
        0,
        scroller.getBoundingClientRect().top - frame.getBoundingClientRect().top,
      );
      const { offsets: values, count } = current.current;
      const start = Math.max(0, rowAt(values, position) - OVERSCAN);
      const end = Math.min(count, rowAt(values, position + scroller.clientHeight) + OVERSCAN + 1);
      setRange((previous) =>
        previous.start === start && previous.end === end ? previous : { start, end },
      );
    };
    const schedule = () => {
      cancelAnimationFrame(animationFrame);
      animationFrame = requestAnimationFrame(measureWindow);
    };
    update.current = measureWindow;
    const observer = new ResizeObserver(schedule);
    observer.observe(scroller);
    scroller.addEventListener('scroll', schedule, { passive: true });
    schedule();
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', schedule);
      cancelAnimationFrame(animationFrame);
      cancelAnimationFrame(focusFrame.current);
    };
  }, []);

  useLayoutEffect(() => {
    let changed = false;
    for (const element of root.current?.querySelectorAll<HTMLElement>('[data-virtual-index]') ??
      []) {
      const index = Number(element.dataset.virtualIndex);
      const item = items[index];
      if (!item) continue;
      const height =
        element.getBoundingClientRect().height +
        (parseFloat(getComputedStyle(element).marginBottom) || 0);
      const key = itemKey(item);
      if (height > 0 && Math.abs((heights.get(key) ?? ESTIMATED_ROW_HEIGHT) - height) > 1) {
        heights.set(key, height);
        changed = true;
      }
    }
    if (changed) setRevision((value) => value + 1);
    update.current();
  });

  useEffect(() => {
    const frame = root.current;
    if (!frame) return;
    let width = frame.clientWidth;
    const observer = new ResizeObserver(() => {
      if (frame.clientWidth === width) return;
      width = frame.clientWidth;
      measurements.width = width;
      heights.clear();
      setRevision((value) => value + 1);
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLElement)) return;
    const index = Number(
      event.target.closest<HTMLElement>('[data-virtual-index]')?.dataset.virtualIndex,
    );
    if (!Number.isInteger(index)) return;
    const next =
      event.key === 'ArrowDown' || (event.key === 'Tab' && !event.shiftKey)
        ? index + 1
        : event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey)
          ? index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? items.length - 1
              : null;
    if (next === null || next < 0 || next >= items.length) return;
    if (event.key === 'Tab' && next >= range.start && next < range.end) return;
    event.preventDefault();
    const frame = root.current,
      scroller = frame?.closest<HTMLElement>('.map-panel-card-body');
    if (!frame || !scroller) return;
    releasePins();
    // Explicit keyboard navigation takes priority over an in-flight container height animation.
    for (
      let parent = frame.parentElement;
      parent && parent !== scroller;
      parent = parent.parentElement
    ) {
      if (!parent.classList.contains('content-transition')) continue;
      pinned.current.push({ element: parent, minHeight: parent.style.minHeight });
      parent.style.minHeight = `${parent.scrollHeight}px`;
      parent.getAnimations().forEach((animation) => {
        if (
          animation.effect instanceof KeyframeEffect &&
          animation.effect.getKeyframes().some((keyframe) => 'height' in keyframe)
        )
          animation.cancel();
      });
    }
    pinTimer.current = window.setTimeout(releasePins, reducedMotion() ? 0 : MOTION_MS);
    scroller.scrollTop +=
      frame.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      current.current.offsets[next];
    update.current();
    cancelAnimationFrame(focusFrame.current);
    focusFrame.current = requestAnimationFrame(() => {
      frame
        .querySelector<HTMLButtonElement>(`[data-virtual-index="${next}"] button`)
        ?.focus({ preventScroll: true });
    });
  };
  const start = Math.min(range.start, items.length),
    end = Math.min(range.end, items.length);
  return (
    <div
      ref={root}
      className="windowed-list"
      role="list"
      aria-label={`全球目录，共${items.length}个目的地`}
      onKeyDown={navigate}
      data-total={items.length}
    >
      <div aria-hidden="true" style={{ height: offsets[start] }} />
      {items.slice(start, end).map((item, index) =>
        cloneElement(renderItem(item), {
          key: itemKey(item),
          role: 'listitem',
          'aria-posinset': start + index + 1,
          'aria-setsize': items.length,
          ...{ 'data-virtual-index': start + index },
        }),
      )}
      <div aria-hidden="true" style={{ height: offsets[items.length] - offsets[end] }} />
    </div>
  );
}
