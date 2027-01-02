/**
 * 地图交互输入控制器：
 * 统一处理鼠标拖拽、双指缩放、滚轮缩放、点击命中（中国省市与全球国家）以及键盘方向键平移。
 */
import { within } from './shared.jsx';
import { unproj, wrap } from './geometry.jsx';
import { hitCnDivision } from './cnDivisions.jsx';

export function bindChartInput(atlas, canvas, flags, listen) {
  const pointer = (e) => [e.clientX, e.clientY];
  const pinch = () => {
    const [[x, y], [u, v]] = Array.from(atlas.keys.values());
    return [(x + u) / 2, (y + v) / 2, Math.hypot(u - x, v - y)];
  };

  for (const layer of [canvas, flags])
    listen(layer, 'pointerdown', (e) => {
      atlas.downPin = e.target.closest('.geoPin')?.dataset.pin;
      atlas.downCode = e.target.closest('.marker')?.dataset.code;
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      atlas.stop();
      atlas.hideTip();
      atlas.keys.set(e.pointerId, pointer(e));
      canvas.classList.add('moving');
      atlas.start = pointer(e);
      atlas.drag = atlas.keys.size > 1;
      if (atlas.keys.size >= 2) atlas.touch = pinch();
    });

  for (const layer of [flags, canvas])
    listen(layer, 'pointermove', (e) => {
      const [x, y] = pointer(e);
      if (!atlas.keys.has(e.pointerId)) {
        if (!atlas.picking && e.pointerType === 'mouse' && !atlas.keys.size && !atlas.goal) {
          atlas.cursor = [x, y];
          const cnHit = hitCnDivision(atlas, x, y);
          if (cnHit) atlas.showCnTip(cnHit, [x, y]);
          else atlas.showTip(atlas.hit(x, y), [x, y]);
        }
        return;
      }
      const [u, v] = atlas.keys.get(e.pointerId);
      atlas.keys.set(e.pointerId, [x, y]);
      if (!atlas.drag && Math.hypot(x - atlas.start[0], y - atlas.start[1]) < 4) return;
      atlas.drag = true;
      if (atlas.keys.size > 1) {
        const [a, b, len] = pinch(),
          [ox, oy, old] = atlas.touch;
        atlas.adjust(len / Math.max(old, 1), ox, oy, a, b);
        atlas.touch = [a, b, len];
      } else atlas.adjust(1, u, v, x, y);
    });

  const release = (e) => {
    if (!atlas.keys.has(e.pointerId)) return;
    atlas.keys.delete(e.pointerId);
    if (!atlas.keys.size) {
      canvas.classList.remove('moving');
      atlas.repaint();
      if (!atlas.drag && e.type === 'pointerup') {
        const [tapX, tapY] = pointer(e);
        const landmark = atlas.landmarks?.find(
          (p) => Math.abs(tapX - p.x) < p.half + 5 && Math.abs(tapY - p.y + 8) < 15,
        );
        if (landmark && atlas.mode !== 'trip' && !atlas.downPin) {
          const { x, y, text } = landmark,
            { lng, lat, s } = atlas.cam;
          atlas.call.current.pin({
            lng: wrap(lng + (x - atlas.w / 2) / s, 0),
            lat: unproj(lat - (y - atlas.h / 2) / s),
            code: atlas.hit(x, y, true),
            city: text,
          });
          return;
        }
        if (atlas.picking) {
          const [x, y] = pointer(e);
          const { lng, lat, s } = atlas.cam;
          atlas.fly(
            { lng: lng + (x - atlas.w / 2) / s, lat: lat - (y - atlas.h / 2) / s, s },
            true,
            230,
            true,
          );
          return;
        }
        if (atlas.downPin) {
          atlas.pins.find((p) => p.key === atlas.downPin)?.action();
          return;
        }
        if (atlas.mode === 'plan' && atlas.cam.s >= 1500) {
          const [x, y] = pointer(e),
            { lng, lat, s } = atlas.cam;
          atlas.call.current.pin({
            lng: wrap(lng + (x - atlas.w / 2) / s, 0),
            lat: unproj(lat - (y - atlas.h / 2) / s),
            code: atlas.hit(x, y),
            city: '',
          });
          return;
        }
        if (!atlas.downCode) {
          const cnHit = hitCnDivision(atlas, tapX, tapY);
          if (cnHit) {
            atlas.pickCn(cnHit);
            return;
          }
        }
        const code = atlas.downCode || atlas.hit(...pointer(e));
        if (code) atlas.pick(code);
        else atlas.call.current.blank();
      }
    }
  };

  for (const layer of [flags, canvas]) {
    listen(layer, 'pointerup', release);
    listen(layer, 'pointercancel', release);
  }
  listen(canvas, 'pointerleave', () => atlas.hideTip());

  for (const wheelTarget of [canvas, flags])
    listen(
      wheelTarget,
      'wheel',
      (e) => {
        e.preventDefault();
        atlas.hideTip();
        atlas.zoom(
          Math.exp(
            -within(e.deltaY * (e.deltaMode ? 15 : 1), -320, 320) * (e.ctrlKey ? 0.009 : 0.0026),
          ),
          e.clientX,
          e.clientY,
          true,
        );
      },
      { passive: false },
    );

  listen(canvas, 'keydown', (e) => {
    if (['+', '=', '-', '_'].includes(e.key))
      atlas.zoom(['+', '='].includes(e.key) ? 1.45 : 1 / 1.45);
    else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      atlas.stop();
      atlas.adjust(
        1,
        0,
        0,
        e.key === 'ArrowLeft' ? 82 : e.key === 'ArrowRight' ? -82 : 0,
        e.key === 'ArrowUp' ? 82 : e.key === 'ArrowDown' ? -82 : 0,
      );
    }
  });
}
