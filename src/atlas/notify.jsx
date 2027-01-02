/**
 * 统一站内提醒与通知系统：
 * 提供双层标准接口，收口全站所有提示与提醒：
 * 1. notify.light(...)：非阻塞轻提示（可不理会，支持语义色调、定时自动消失与可选操作按钮）；
 * 2. notify.strong(...)：强提示弹窗（用于重要确认、临近出发提醒或状态冲突等需用户明确处理的场景）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, Bell, CheckCircle2, Info, X } from 'lucide-react';
import { icon } from './art.jsx';

const TONE_ICONS = {
  info: Info,
  success: CheckCircle2,
  warn: AlertTriangle,
  error: AlertCircle,
  bell: Bell,
};

/** 统一站内通知状态 Hook，返回 { light, strong, dismissLight, dismissStrong, currentLight, currentStrong } */
export function useNotify() {
  const [currentLight, setCurrentLight] = useState(null);
  const [currentStrong, setCurrentStrong] = useState(null);
  const timerRef = useRef(0);
  const exitTimerRef = useRef(0);
  const seqRef = useRef(0);

  const clearTimers = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = 0;
    }
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = 0;
    }
  }, []);

  /** 先触发淡出动画（240ms），结束后再卸载轻提示节点 */
  const dismissLight = useCallback((id) => {
    setCurrentLight((cur) => {
      if (!cur || cur.leaving || (id && cur.id !== id)) return cur;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = 0;
      }
      const targetUid = cur.uid;
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = 0;
        setCurrentLight((latest) => (latest?.uid === targetUid ? null : latest));
      }, 240);
      return { ...cur, leaving: true };
    });
  }, []);

  /** 触发轻提示（传入纯文本或配置对象） */
  const light = useCallback(
    (input) => {
      clearTimers();
      if (!input) {
        setCurrentLight(null);
        return;
      }
      const opts = typeof input === 'string' ? { text: input } : input;
      const uid = ++seqRef.current;
      const hasActions = Boolean(opts.action || opts.secondary);
      const sticky = opts.sticky ?? hasActions;
      const duration = opts.duration ?? (sticky ? 0 : 2800);
      const next = {
        uid,
        id: opts.id || 'light-' + uid,
        tone: opts.tone || 'info',
        title: opts.title || '',
        text: opts.text || '',
        action: opts.action || null,
        secondary: opts.secondary || null,
        sticky,
        leaving: false,
      };
      setCurrentLight(next);
      if (duration > 0) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = 0;
          dismissLight(next.id);
        }, duration);
      }
    },
    [clearTimers, dismissLight],
  );

  const dismissStrong = useCallback(() => {
    setCurrentStrong(null);
  }, []);

  /** 触发强提示弹窗 */
  const strong = useCallback((opts) => {
    if (!opts) {
      setCurrentStrong(null);
      return;
    }
    const uid = ++seqRef.current;
    setCurrentStrong({
      uid,
      id: opts.id || 'strong-' + uid,
      tone: opts.tone || 'info',
      title: opts.title || '提示',
      text: opts.text || '',
      linkLabel: opts.linkLabel || '',
      onLink: opts.onLink || null,
      confirmLabel: opts.confirmLabel || '知道了',
      cancelLabel: opts.cancelLabel || '',
      onConfirm: opts.onConfirm || null,
      onCancel: opts.onCancel || null,
      dismissible: opts.dismissible !== false,
    });
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  return {
    light,
    strong,
    dismissLight,
    dismissStrong,
    currentLight,
    currentStrong,
  };
}

/** 强提示弹窗渲染器（基于原生 dialog，支持键盘与焦点隔离） */
function StrongDialog({ item, dismiss }) {
  const ref = useRef(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) d.showModal();
    return () => {
      if (d.open) d.close();
    };
  }, [item.uid]);

  const ToneIcon = TONE_ICONS[item.tone] || Info;
  const handleCancel = () => {
    item.onCancel?.();
    dismiss();
  };
  const handleConfirm = () => {
    item.onConfirm?.();
    dismiss();
  };

  return (
    <dialog
      ref={ref}
      className={'notifyDialog tone-' + item.tone}
      onCancel={(e) => {
        e.preventDefault();
        if (item.dismissible) handleCancel();
      }}
      onClick={(e) => {
        if (item.dismissible && e.target === e.currentTarget) handleCancel();
      }}
    >
      <div className="notifyDialogBody">
        <div className={'notifyDialogIcon tone-' + item.tone}>{icon(ToneIcon, 22)}</div>
        <h3>{item.title}</h3>
        {(item.text || item.linkLabel) && (
          <p>
            {item.text}
            {item.linkLabel && (
              <button
                type="button"
                className="notifyInlineLink"
                onClick={() => {
                  item.onLink?.();
                  dismiss();
                }}
              >
                {item.linkLabel}
              </button>
            )}
          </p>
        )}
      </div>
      <div className="notifyDialogActions">
        {item.cancelLabel && (
          <button type="button" className="notifyBtnGhost" onClick={handleCancel}>
            {item.cancelLabel}
          </button>
        )}
        <button type="button" className="notifyBtnPrimary" onClick={handleConfirm}>
          {item.confirmLabel}
        </button>
      </div>
    </dialog>
  );
}

/** 站内通知挂载宿主：统一渲染轻提示浮卡与强提示弹窗 */
export function NotifyHost({ notify }) {
  const { currentLight, currentStrong, dismissLight, dismissStrong } = notify;
  const LightIcon = currentLight ? TONE_ICONS[currentLight.tone] || Info : Info;

  return (
    <>
      {currentLight && (
        <div
          key={currentLight.uid}
          className={
            'notifyLight surface tone-' +
            currentLight.tone +
            (currentLight.action || currentLight.secondary ? ' actionable' : '') +
            (currentLight.leaving ? ' leaving' : '')
          }
          role="status"
          aria-live="polite"
        >
          <span className={'notifyLightDot tone-' + currentLight.tone} aria-hidden="true">
            {icon(LightIcon, 16)}
          </span>
          <div className="notifyLightCopy">
            {currentLight.title && <b>{currentLight.title}</b>}
            <span>{currentLight.text}</span>
          </div>
          {(currentLight.secondary || currentLight.action) && (
            <div className="notifyLightActions">
              {currentLight.secondary && (
                <button
                  type="button"
                  className="notifyLightGhost"
                  onClick={() => {
                    currentLight.secondary.onClick?.();
                    dismissLight(currentLight.id);
                  }}
                >
                  {currentLight.secondary.label}
                </button>
              )}
              {currentLight.action && (
                <button
                  type="button"
                  className="notifyLightPrimary"
                  onClick={() => {
                    currentLight.action.onClick?.();
                    dismissLight(currentLight.id);
                  }}
                >
                  {currentLight.action.label}
                </button>
              )}
            </div>
          )}
          {currentLight.sticky && (
            <button
              type="button"
              className="notifyLightClose"
              aria-label="关闭提示"
              onClick={() => dismissLight(currentLight.id)}
            >
              {icon(X, 14)}
            </button>
          )}
        </div>
      )}
      {currentStrong && <StrongDialog item={currentStrong} dismiss={dismissStrong} />}
    </>
  );
}
