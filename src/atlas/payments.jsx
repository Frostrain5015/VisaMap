/**
 * 目的地支付生态与实时汇率换算模块：
 * 面向中国大陆旅客展示各国/地区实际可用的支付方式、普及率预警与实时汇率计算器。
 */
import { useEffect, useState } from 'react';
import { ArrowLeftRight, Banknote, Check, ChevronRight, CreditCard, QrCode } from 'lucide-react';
import { gateway } from './gateway';
import { icon } from './art.jsx';

import { PAYMENT_PROFILES } from './paymentProfiles.js';
function resolvePayCode(code) {
  if (!code) return '';
  if (PAYMENT_PROFILES[code]) return code;
  const base = code.includes('-') ? code.split('-')[0] : code;
  return base;
}

function hasPaymentGuide(code) {
  const key = resolvePayCode(code);
  return Boolean(key && PAYMENT_PROFILES[key]);
}

// 支付缺口和优先级由 TravelChecks 统一计算。
function evaluatePaymentAlert(code, alerts) {
  return (
    alerts?.[code] ??
    alerts?.[resolvePayCode(code)] ?? {
      severity: 'neutral',
      summary: alerts ? '支付资料暂不可用' : '正在核对支付工具',
      detail: '',
    }
  );
}

let ratesCache = null;
let ratesPromise = null;

function fetchRatesCached() {
  if (ratesCache) return Promise.resolve(ratesCache);
  if (!ratesPromise) {
    ratesPromise = gateway
      .rates()
      .then((data) => {
        ratesCache = data;
        return data;
      })
      .catch((err) => {
        ratesPromise = null;
        throw err;
      });
  }
  return ratesPromise;
}

/** 格式化汇率换算金额：大于等于 1 保留两位小数，极小值保留四位 */
function formatMoney(n) {
  if (!Number.isFinite(n)) return '';
  if (n === 0) return '0';
  if (Math.abs(n) >= 1) return String(Math.round(n * 100) / 100);
  return String(Math.round(n * 10000) / 10000);
}

function RateCalculator({ currencyCode, currencyName, unit = 1, presets = [100, 500, 1000] }) {
  const [data, setData] = useState(ratesCache);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [localAmt, setLocalAmt] = useState(() => String(presets[0] ?? 100));
  const [cnyAmt, setCnyAmt] = useState('');
  const [activeSide, setActiveSide] = useState('local');

  useEffect(() => {
    setLocalAmt(String(presets[0] ?? 100));
    setActiveSide('local');
  }, [currencyCode]);

  useEffect(() => {
    if (ratesCache) {
      setData(ratesCache);
      return;
    }
    let alive = true;
    setFailed(false);
    fetchRatesCached()
      .then((res) => {
        if (alive) setData(res);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  const perCny = data?.rates?.[currencyCode];

  useEffect(() => {
    if (!perCny) return;
    if (activeSide === 'local') {
      const v = Number(localAmt);
      setCnyAmt(localAmt === '' || !Number.isFinite(v) ? '' : formatMoney(v / perCny));
    } else {
      const v = Number(cnyAmt);
      setLocalAmt(cnyAmt === '' || !Number.isFinite(v) ? '' : formatMoney(v * perCny));
    }
  }, [perCny, currencyCode]);

  const onLocalChange = (raw) => {
    setActiveSide('local');
    setLocalAmt(raw);
    if (!perCny) return;
    const v = Number(raw);
    setCnyAmt(raw === '' || !Number.isFinite(v) ? '' : formatMoney(v / perCny));
  };

  const onCnyChange = (raw) => {
    setActiveSide('cny');
    setCnyAmt(raw);
    if (!perCny) return;
    const v = Number(raw);
    setLocalAmt(raw === '' || !Number.isFinite(v) ? '' : formatMoney(v * perCny));
  };

  if (failed) {
    return (
      <div className="fxCard fxEmpty">
        <span>实时汇率暂不可用</span>
        <button type="button" className="link" onClick={() => setAttempt((n) => n + 1)}>
          重试
        </button>
      </div>
    );
  }

  if (!perCny) {
    return (
      <div className="fxCard fxLoading" role="status" aria-label="汇率加载中">
        <span>正在获取实时汇率</span>
      </div>
    );
  }

  const unitInCny = unit / perCny;
  const updated = new Date(data.fetchedAt).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="fxCard" aria-label="实时汇率计算器">
      <div className="fxHead">
        <strong className="fxRate">
          {unit} {currencyCode} ≈ {formatMoney(unitInCny)} CNY
        </strong>
        <small>
          1 CNY ≈ {formatMoney(perCny)} {currencyCode}
        </small>
      </div>
      <div className="fxInputs">
        <label className="fxField">
          <span>
            {currencyName} {currencyCode}
          </span>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            aria-label={currencyName + '金额'}
            value={localAmt}
            onChange={(ev) => onLocalChange(ev.target.value)}
          />
        </label>
        <span className="fxSwap" aria-hidden="true">
          {icon(ArrowLeftRight, 15)}
        </span>
        <label className="fxField">
          <span>人民币 CNY</span>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            aria-label="人民币金额"
            value={cnyAmt}
            onChange={(ev) => onCnyChange(ev.target.value)}
          />
        </label>
      </div>
      <div className="fxFoot">
        <div className="fxPresets">
          {presets.map((val) => (
            <button
              key={val}
              type="button"
              className={Number(localAmt) === val ? 'fxChip on' : 'fxChip'}
              onClick={() => onLocalChange(String(val))}
            >
              {val} {currencyCode}
            </button>
          ))}
        </div>
        <small className="fxTime">{updated} 更新</small>
      </div>
    </div>
  );
}

const METHOD_ICONS = {
  card: CreditCard,
  wallet: QrCode,
  cash: Banknote,
};

function Payments({ a, r, c }) {
  const profile = PAYMENT_PROFILES[resolvePayCode(c)];
  const currencyName = profile?.name || r?.[4];
  const currencyCode = profile?.code || r?.[5];
  if (!profile && !currencyCode) return <p className="empty">暂无当地支付资料</p>;
  const userTools = new Set(a.tools || []);

  return (
    <div className="payments">
      {currencyCode && (
        <RateCalculator
          currencyCode={currencyCode}
          currencyName={currencyName || currencyCode}
          unit={profile?.unit ?? 1}
          presets={profile?.presets ?? [100, 500, 1000]}
        />
      )}
      {profile && (
        <>
          <div className="deck payDeck">
            <h3>当地支付方式</h3>
            <button type="button" onClick={() => a.show('tools')}>
              我的支付工具 {icon(ChevronRight, 15)}
            </button>
          </div>
          <div className="payList">
            {profile.methods.map((m) => {
              const owned = m.matches?.some((t) => userTools.has(t));
              return (
                <div key={m.title} className="payItem">
                  <span className="payGlyph" aria-hidden="true">
                    {icon(METHOD_ICONS[m.kind] || CreditCard, 19)}
                  </span>
                  <div className="payBody">
                    <div className="payTitleRow">
                      <b>{m.title}</b>
                      {owned && (
                        <span className="payOwned" aria-label="已拥有">
                          {icon(Check, 14)}
                        </span>
                      )}
                    </div>
                    <p>{m.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export { Payments, hasPaymentGuide, evaluatePaymentAlert };
