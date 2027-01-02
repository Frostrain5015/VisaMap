/**
 * 自研行程时间区间日历选择器（TripDateRangePicker）：
 * - 极简非文本视觉语言：实心翡翠端点与浅青连接带表示选中区间，浅斜纹表示其他行程内部已占日期，
 *   底部橙点标识其他行程可衔接端点，细圈标识今日；
 * - 两次点击即可完成选区（先点出发日，再点离开日），点击外层保存按钮即落盘。
 */
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { day } from './shared.jsx';
import { icon } from './art.jsx';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

/** 将 YYYY-MM-DD 解析为 { y, m(1-12), d } */
function parseIso(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

/** 格式化为 YYYY-MM-DD */
function toIso(y, m, d) {
  return (
    String(y).padStart(4, '0') + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0')
  );
}

/**
 * 判断候选区间 [s, e] 是否与其他行程存在冲突：
 * 前后端点允许同天接壤（即 e === o.start 或 s === o.end 均视为合法衔接）。
 */
export function hasTripOverlap(s, e, others) {
  if (!s || !e || !others?.length) return false;
  for (const o of others) {
    if (!o?.start || !o?.end) continue;
    if (s < o.end && e > o.start) return true;
  }
  return false;
}

/** 构建当月 7 列日历网格（前置空白 + 当月全部日期） */
function buildMonthCells(y, m) {
  const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const totalDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= totalDays; d++) {
    cells.push({
      d,
      iso: toIso(y, m, d),
      dow: (firstDow + d - 1) % 7,
    });
  }
  return cells;
}

export function TripDateRangePicker({ start, end, onChange, occupied = [], past = false }) {
  const anchor = parseIso(start) || parseIso(day) || { y: 2027, m: 1, d: 1 };
  const [view, setView] = useState(() => ({ y: anchor.y, m: anchor.m }));
  const [pickingEnd, setPickingEnd] = useState(false);
  const [hoverIso, setHoverIso] = useState('');
  const [hint, setHint] = useState('');

  const shiftMonth = (delta) => {
    setView(({ y, m }) => {
      const next = m + delta;
      if (next < 1) return { y: y - 1, m: 12 };
      if (next > 12) return { y: y + 1, m: 1 };
      return { y, m: next };
    });
  };

  // 为当月内每一天计算占用状态：interior（严格内部，不可选）与 edge（起止端点，可同天衔接）
  const cells = useMemo(() => buildMonthCells(view.y, view.m), [view.y, view.m]);
  const dayMeta = useMemo(() => {
    const map = new Map();
    for (const cell of cells) {
      if (!cell) continue;
      const iso = cell.iso;
      let interior = false;
      let edgeStart = false;
      let edgeEnd = false;
      let city = '';
      for (const o of occupied) {
        if (!o?.start || !o?.end) continue;
        if (iso > o.start && iso < o.end) {
          interior = true;
          city = o.city || '';
          break;
        }
        if (iso === o.start) {
          edgeStart = true;
          if (!city) city = o.city || '';
        }
        if (iso === o.end) {
          edgeEnd = true;
          if (!city) city = o.city || '';
        }
      }
      map.set(iso, {
        interior,
        edge: !interior && (edgeStart || edgeEnd),
        city,
      });
    }
    return map;
  }, [cells, occupied]);

  const previewEnd =
    pickingEnd &&
    hoverIso &&
    start &&
    hoverIso >= start &&
    !hasTripOverlap(start, hoverIso, occupied)
      ? hoverIso
      : '';
  const shownEnd = pickingEnd ? previewEnd : end;

  const isDisabledDay = (iso) => {
    if (past && iso > day) return true;
    const meta = dayMeta.get(iso);
    if (meta?.interior) return true;
    if (pickingEnd && start && iso >= start && hasTripOverlap(start, iso, occupied)) return true;
    return false;
  };

  const handleDayClick = (iso) => {
    if (past && iso > day) return;
    const meta = dayMeta.get(iso);
    if (meta?.interior) {
      setHint(meta.city ? `该日期已被「${meta.city}」行程占用` : '该日期已被其他行程占用');
      return;
    }
    setHint('');
    if (!pickingEnd) {
      onChange(iso, '');
      setPickingEnd(true);
      setHoverIso('');
      return;
    }
    if (start && iso < start) {
      onChange(iso, '');
      setHoverIso('');
      return;
    }
    if (hasTripOverlap(start, iso, occupied)) {
      setHint('所选区间与其他行程重叠');
      return;
    }
    onChange(start, iso);
    setPickingEnd(false);
    setHoverIso('');
  };

  return (
    <div className="calBox">
      <div className="calHead">
        <button
          type="button"
          className="calNavBtn"
          aria-label="上个月"
          onClick={() => shiftMonth(-1)}
        >
          {icon(ChevronLeft, 17)}
        </button>
        <b>
          {view.y}年{view.m}月
        </b>
        <button
          type="button"
          className="calNavBtn"
          aria-label="下个月"
          onClick={() => shiftMonth(1)}
        >
          {icon(ChevronRight, 17)}
        </button>
      </div>

      <div className="calWeekdays" aria-hidden="true">
        {WEEKDAYS.map((w, i) => (
          <span key={w} className={i === 0 || i === 6 ? 'wknd' : ''}>
            {w}
          </span>
        ))}
      </div>

      <div className="calGrid" onMouseLeave={() => setHoverIso('')}>
        {cells.map((cell, idx) => {
          if (!cell) return <i key={'e-' + idx} className="calEmpty" />;
          const { d, iso, dow } = cell;
          const meta = dayMeta.get(iso);
          const isStart = start === iso;
          const isEnd = Boolean(shownEnd && shownEnd === iso);
          const isSameDay = isStart && isEnd;
          const inRange = Boolean(start && shownEnd && iso > start && iso < shownEnd);
          const disabled = isDisabledDay(iso);
          const isToday = iso === day;

          const cls = [
            'calCell',
            dow === 0 || dow === 6 ? 'wknd' : '',
            isToday ? 'today' : '',
            meta?.interior ? 'occInterior' : '',
            meta?.edge ? 'occEdge' : '',
            inRange ? (pickingEnd ? 'inRange preview' : 'inRange') : '',
            isStart ? 'isStart' : '',
            isStart && shownEnd && shownEnd !== start ? 'hasEnd' : '',
            isEnd ? (pickingEnd ? 'isEnd preview' : 'isEnd') : '',
            isSameDay ? 'isSameDay' : '',
            disabled ? 'disabled' : '',
          ]
            .filter(Boolean)
            .join(' ');

          const title = meta?.interior
            ? `${iso} 已被${meta.city || '其他行程'}占用`
            : meta?.edge
              ? `${iso} ${meta.city || '其他行程'}`
              : iso;

          return (
            <button
              key={iso}
              type="button"
              className={cls}
              disabled={disabled}
              title={title}
              aria-label={title}
              aria-pressed={isStart || isEnd}
              onClick={() => handleDayClick(iso)}
              onMouseEnter={() => {
                if (pickingEnd && !disabled) setHoverIso(iso);
              }}
            >
              <span>{d}</span>
              {meta?.edge && !isStart && !isEnd && <i className="calEdgeDot" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      {hint && (
        <p className="calHint" role="status">
          {hint}
        </p>
      )}
    </div>
  );
}
