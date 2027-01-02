/**
 * 目的地海报轮播卡片（Hero）与全屏画廊（Gallery）组件：
 * 支持滑动切换、View Transitions 过渡动画以及城市/国家海报索引浏览。
 */
import { useState, useRef, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { Icon, icon } from './art.jsx';
import { shortName, find, reduce, FlagImg } from './shared.jsx';
import { trim } from './briefing.jsx';
import { ChevronLeft, ChevronRight, X, ArrowRight, Layers } from 'lucide-react';
import { cityIndex } from './catalog.jsx';
import { prints, covers } from './printIndex';
import { PrintImage } from './PrintImage.jsx';
export { posters } from './printIndex';

function explore(a, entry) {
  const town = cityIndex.get(entry.cityId);
  if (!town || town.code !== entry.code) return a.open(entry.code);
  const index = entry.isSight ? town.sites.findIndex((s) => s[0] === entry.scene) : -1;
  a.goCity(town, index < 0 ? null : index);
}
const label = (entry) => (entry.isSight ? entry.scene : entry.name);
function Hero({ a }) {
  const c = a.cover,
    entry = covers.get(c);
  // The Japan cover is a national landscape. Its Tokyo card is still available in the gallery.
  const target = c === 'JP' ? null : cityIndex.get(entry.cityId);
  const title = target ? entry.name : shortName(c);
  return (
    <div
      className="folio"
      onTouchStart={(e) => (a.touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const d = e.changedTouches[0].clientX - a.touch.current;
        if (Math.abs(d) > 45) a.shift(d < 0 ? 1 : -1);
      }}
    >
      <button
        className="postcard"
        aria-label={'探索' + title}
        onClick={() => (target ? explore(a, entry) : a.open(c))}
      >
        <div className="paint" key={c}>
          <PrintImage entry={entry} />
        </div>
        <div className="grain" />
        <div className="label" key={'title' + c}>
          <b>{trim(title)}</b>
          <span>{(target?.en || find(c)?.english || entry.name).toUpperCase()}</span>
        </div>
      </button>
      <div className="turn">
        <Icon label="上一张海报" symbol={ChevronLeft} action={() => a.shift(-1)} />
        <Icon label="下一张海报" symbol={ChevronRight} action={() => a.shift(1)} />
      </div>
    </div>
  );
}

function Gallery({ a }) {
  const [grid, setGrid] = useState(a.modal.kind === 'grid'),
    [i, j] = useState(() =>
      Math.max(
        0,
        prints.findIndex((print) => print.key === (a.modal.printKey ?? covers.get(a.cover)?.key)),
      ),
    ),
    entry = prints[i],
    c = entry.key,
    ref = useRef(null),
    start = useRef(0),
    turn = (x) => j((n) => (n + x + prints.length) % prints.length);
  useLayoutEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  const scrollTop = useRef(0),
    transition = useRef(null);
  const swap = (idx, toGrid) => {
    const el = ref.current;
    if (!el?.open) return;
    transition.current?.skipTransition();
    if (!toGrid) scrollTop.current = el.scrollTop;
    const focusImage = () =>
      toGrid ? el.querySelector('.art') : el.querySelectorAll('.tile')[idx];
    const change = () => {
      if (!el.open) return;
      flushSync(() => {
        j(idx);
        setGrid(toGrid);
      });
      el.scrollTop = toGrid ? scrollTop.current : 0;
      const active = toGrid
        ? el.querySelectorAll('.sheetgrid button')[idx]
        : el.querySelector('.galleryEnter');
      active?.focus({ preventScroll: true });
      if (toGrid && active) {
        const b = active.getBoundingClientRect(),
          box = el.getBoundingClientRect();
        if (b.top < box.top + 60 || b.bottom > box.bottom - 5)
          el.scrollTop += b.top - box.top - (box.height - b.height) / 2;
      }
    };
    if (reduce() || !document.startViewTransition) {
      const old = el.offsetHeight;
      change();
      if (!reduce()) {
        el.animate([{ height: old + 'px' }, { height: el.offsetHeight + 'px' }], {
          duration: 290,
          easing: 'cubic-bezier(.2,.8,.25,1)',
        });
        el.firstElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 230 });
      }
      return;
    }
    const first = focusImage();
    if (first) first.style.viewTransitionName = 'selected-print';
    const swapView = document.startViewTransition(() => {
      change();
      const last = toGrid ? el.querySelectorAll('.tile')[idx] : el.querySelector('.art');
      if (last) last.style.viewTransitionName = 'selected-print';
    });
    transition.current = swapView;
    swapView.finished.finally(() => {
      if (transition.current === swapView) {
        transition.current = null;
        for (const item of el.querySelectorAll('.art,.tile')) item.style.viewTransitionName = '';
      }
    });
  };
  return (
    <dialog
      className="gallery"
      aria-label="目的地海报"
      ref={ref}
      onClick={(e) => {
        if (e.target === ref.current) a.close();
      }}
      onCancel={(e) => {
        e.preventDefault();
        a.close();
      }}
      onKeyDown={(e) => {
        if (grid) return;
        if (e.key === 'ArrowRight') turn(1);
        if (e.key === 'ArrowLeft') turn(-1);
      }}
    >
      {grid ? (
        <section className="sheets">
          <header>
            <h2>目的地海报</h2>
            <Icon label="关闭" symbol={X} action={a.close} />
          </header>
          <div className="sheetgrid">
            {prints.map((item, idx) => (
              <button key={item.key} onClick={() => swap(idx, false)}>
                <div className="tile">
                  <PrintImage entry={item} lazy />
                  <div className="grain" />
                </div>
                <div className="under">
                  <FlagImg code={item.code} />
                  <b>{label(item)}</b>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div
          onTouchStart={(e) => (start.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            let dx = e.changedTouches[0].clientX - start.current;
            if (Math.abs(dx) > 40) turn(dx < 0 ? 1 : -1);
          }}
        >
          <div className="art">
            <div className="paint" key={c}>
              <PrintImage entry={entry} />
            </div>
            <div className="grain" />
            <Icon symbol={X} label="关闭" action={a.close} />
          </div>
          <div className="meta">
            <div key={c}>
              <small>{entry.name}</small>
              <h2>{entry.scene}</h2>
            </div>
            <div className="grow" />
            <Icon label="上一张海报" symbol={ChevronLeft} action={() => turn(-1)} />
            <small>
              {i + 1} / {prints.length}
            </small>
            <Icon label="下一张海报" symbol={ChevronRight} action={() => turn(1)} />
          </div>
          <div className="galleryfoot">
            <button
              className="link galleryEnter"
              onClick={() => {
                if (entry.isCover) a.chooseCover(entry.code);
                explore(a, entry);
              }}
            >
              <FlagImg code={entry.code} /> 探索{label(entry)} {icon(ArrowRight, 17)}
            </button>
            <button className="back" onClick={() => swap(i, true)}>
              {icon(Layers, 16)}海报集
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export { Gallery, Hero };
