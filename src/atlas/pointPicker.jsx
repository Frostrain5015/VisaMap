/**
 * 地图自由选点浮层与邻近城市匹配模块：
 * 允许用户通过移动地图十字准星选取任意经纬度坐标，并在 25 公里内匹配最近的地名词典城市以复用行前简报。
 */
import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { allDestinations } from '../destinationDirectory.ts';
import { shortName } from './shared.jsx';
import { territories } from './catalog.jsx';
import { wrap, proj } from './geometry.jsx';

const regions = allDestinations
  .filter((d) => !d.parentCode)
  .sort((a, b) => shortName(a.code).localeCompare(shortName(b.code), 'zh'));

/** 查找距给定坐标 25 公里以内最近的地名词典城市（仅用于补充简报，不改写原始坐标） */
export function nearbyCity(point) {
  let best,
    distance = 25;
  for (const city of territories[point.code] || []) {
    const km =
      111.32 *
      Math.hypot(
        (wrap(city.lng, point.lng) - point.lng) * Math.cos((point.lat * Math.PI) / 180),
        city.lat - point.lat,
      );
    if (km < distance) {
      best = city;
      distance = km;
    }
  }
  return best;
}

/** 地图自由选点模式浮层：进入时聚焦到种子坐标，退出时平滑恢复原视角 */
export function PointPicker({ seed, map, cancel, confirm }) {
  const [customName, setCustomName] = useState('');
  const isCustomSpot = Boolean(seed.customForStopId);

  useEffect(() => {
    const initial = map.pickOrigin || { ...map.cam };
    map.pickOrigin = initial;
    map.picking = seed;
    map.hideTip();
    if (!isCustomSpot) map.c.focus();
    if (seed.lng != null)
      map.fly({
        lng: wrap(seed.lng, map.cam.lng),
        lat: proj(seed.lat),
        s: seed.city ? 24000 : initial.s,
      });
    else map.stop();
    return () => {
      map.picking = false;
      map.fly(initial);
      queueMicrotask(() => {
        if (!map.picking) map.pickOrigin = null;
      });
    };
  }, [seed, map, isCustomSpot]);

  const accept = () => {
    const { lng, lat, code } = map.centerPoint();
    const original =
      seed.lng != null &&
      Math.abs(wrap(lng, seed.lng) - seed.lng) < 0.00001 &&
      Math.abs(lat - seed.lat) < 0.00001;
    const point = original ? seed : { lng, lat, code, city: seed.city || '' };
    confirm({
      ...point,
      code: regions.some((d) => d.code === point.code) ? point.code : '',
      customName: customName.trim(),
      customForStopId: seed.customForStopId || null,
    });
  };

  return (
    <>
      <MapPin className="pointTarget" size={38} fill="currentColor" stroke="white" />
      <div className={'pointBar surface' + (isCustomSpot ? ' customSpotBar' : '')}>
        <button type="button" className="link" onClick={cancel}>
          取消
        </button>
        {isCustomSpot ? (
          <input
            type="text"
            className="pointNameInput"
            value={customName}
            maxLength={40}
            placeholder="输入地点名称（移动地图对准位置）"
            onChange={(e) => setCustomName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                accept();
              }
            }}
          />
        ) : (
          <b>{seed.city || '移动地图选点'}</b>
        )}
        <button type="button" className="primary" onClick={accept}>
          {isCustomSpot ? '加入行程' : '选这里'}
        </button>
      </div>
    </>
  );
}
