import type { Map as LibreMap } from 'maplibre-gl';
import { MOTION_MS, reducedMotion } from './components/Motion';

export interface CountryPalette {
  code: string;
  color: string;
  outlineColor: string;
}
function blend(from: string, to: string, progress: number): string {
  const channels = [1, 3, 5].map((offset) => {
    const start = parseInt(from.slice(offset, offset + 2), 16);
    const end = parseInt(to.slice(offset, offset + 2), 16);
    return Math.round(start + (end - start) * progress)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

/** Geometry stays fixed. Only changed feature colors and a shared blend parameter are updated. */
export class MapColorMotion {
  private colors = new Map<string, { from: string; to: string; outline: string }>();
  private progress = 1;
  private frame = 0;
  constructor(
    private map: LibreMap,
    private surface: HTMLElement,
  ) {}
  update(palette: CountryPalette[]) {
    const changes = palette.filter((item) => {
      const previous = this.colors.get(item.code);
      return !previous || previous.to !== item.color || previous.outline !== item.outlineColor;
    });
    if (!changes.length) return;
    const initial = this.colors.size === 0;
    cancelAnimationFrame(this.frame);
    // Include still-moving countries so a rapid second update starts at their current visual color.
    for (const item of palette) {
      const previous = this.colors.get(item.code);
      const from = previous ? blend(previous.from, previous.to, this.progress) : item.color;
      this.colors.set(item.code, { from, to: item.color, outline: item.outlineColor });
      this.map.setFeatureState(
        { source: 'countries', id: item.code },
        {
          fromColor: from,
          toColor: item.color,
          outlineColor: item.outlineColor,
        },
      );
    }
    this.setProgress(0);
    if (initial || reducedMotion()) {
      this.finish();
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const fraction = Math.min(1, (now - start) / MOTION_MS);
      this.setProgress(1 - Math.pow(1 - fraction, 3));
      if (fraction < 1) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }
  private setProgress(value: number) {
    this.progress = value;
    this.map.setGlobalStateProperty('policyBlend', value);
    this.surface.dataset.colorBlend = String(value);
  }
  finish() {
    cancelAnimationFrame(this.frame);
    this.setProgress(1);
  }
  dispose() {
    cancelAnimationFrame(this.frame);
  }
}
