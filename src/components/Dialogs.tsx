import { MotionList, Reveal, useAutofillFeedback } from './ContentMotion';
import { usePresencePhase } from './Motion';
import { useEffect, useRef, useState } from 'react';
import { suggestedInitialEntryDeadline, suggestedVisaExpiry } from '../visaValidity';
import { TRAVEL_DOCUMENT_TYPES } from '../documentTypes';
import type { FormEvent, ReactNode } from 'react';
import { FileCheck2, Info, ShieldCheck, X } from 'lucide-react';
import type { EntryCount, Passport, TravelPurpose, Visa, VisaPurpose } from '../domain';
import {
  dateValue,
  isVisaPurpose,
  PURPOSE_LABELS,
  TRAVEL_PURPOSES,
  todayInShanghai,
} from '../domain';
import { findVisaType, resolveVisaType, visaTypesFor, visaTypeName } from '../visaTypes';
import { destinations, findDestination, schengenDestination } from '../destinations';
import { isSchengenCountry } from '../schengen';
import { Flag } from './Common';

export function Dialog({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const phase = usePresencePhase();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    return () => {
      dialog?.close();
      queueMicrotask(() => {
        if (
          previousFocus?.isConnected &&
          !document.querySelector('dialog[open]') &&
          !previousFocus.closest('[inert]')
        )
          previousFocus.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <dialog
      data-phase={phase}
      className={`modal ${wide ? 'modal-wide' : ''}`}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      aria-labelledby="dialog-title"
      onClick={(event) => {
        if (event.target === ref.current) {
          const bounds = ref.current.getBoundingClientRect();
          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          )
            onClose();
        }
      }}
    >
      <div className="modal-header">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" onClick={onClose} aria-label="关闭弹窗">
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function VisaForm({
  passport,
  existing,
  destination,
  authorization = false,
  initialPurpose = 'tourism',
  storageLabel = '仅保存到当前浏览器',
  onSave,
  onClose,
}: {
  passport: Passport;
  existing?: Visa;
  destination?: string;
  authorization?: boolean;
  initialPurpose?: TravelPurpose;
  storageLabel?: string;
  onSave: (visa: Visa) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState(() => {
    const initial =
      existing?.destination ?? destination ?? (passport.type === 'hkmo' ? 'HK' : 'JP');
    return isSchengenCountry(initial) ? 'SCH' : initial;
  });
  const [schengenCountries, setSchengenCountries] = useState<string[]>(
    existing?.schengenCountries ?? [],
  );
  const [start, setStart] = useState(existing?.startsOn ?? '');
  const [issuedOn, setIssuedOn] = useState(existing?.issuedOn ?? '');
  const [end, setEnd] = useState(existing?.expiresOn ?? '');
  const [entries, setEntries] = useState<EntryCount>(existing?.entries ?? 'multiple');
  const [purpose, setPurpose] = useState<VisaPurpose>(existing?.purpose ?? initialPurpose);
  const [typeId, setTypeId] = useState(existing ? (resolveVisaType(existing)?.id ?? '') : '');
  const types = visaTypesFor(code).filter(
    (type) =>
      (!type.documentTypes || type.documentTypes.includes(passport.type)) &&
      (!authorization || type.electronicAuthorization),
  );
  const selectedType = types.find((type) => type.id === typeId);
  const authorizationMode = authorization || !!selectedType?.electronicAuthorization;
  const noun = authorizationMode ? '授权' : '签证';
  const [initialDeadline, setInitialDeadline] = useState(existing?.initialEntryDeadlineOn ?? '');
  const [firstEntered, setFirstEntered] = useState(existing?.firstEnteredOn ?? '');
  const manualInitialDeadlineRef = useRef(!!existing?.initialEntryDeadlineOn);
  useEffect(() => {
    if (!manualInitialDeadlineRef.current)
      setInitialDeadline(suggestedInitialEntryDeadline(selectedType, start) ?? '');
  }, [selectedType, start]);
  const kind = selectedType?.kind ?? 'visa';
  const manualExpiryRef = useRef(!!existing?.expiresOn);
  const [autoExpiry, setAutoExpiry] = useState('');
  const expiryInput = useAutofillFeedback(autoExpiry);
  const deadlineInput = useAutofillFeedback(
    manualInitialDeadlineRef.current ? '' : initialDeadline,
  );
  const suggestedExpiryRef = useRef<string | null>(null);
  useEffect(() => {
    if (manualExpiryRef.current) return;
    const suggested = suggestedVisaExpiry(selectedType, start, entries);
    if (suggested) {
      const calculated =
        selectedType?.electronicAuthorization && suggested > passport.expiresOn
          ? passport.expiresOn
          : suggested;
      setEnd(calculated);
      setAutoExpiry(calculated);
    } else if (suggestedExpiryRef.current) {
      setEnd('');
      setAutoExpiry('');
    }
    suggestedExpiryRef.current = suggested;
  }, [selectedType, start, entries, passport.expiresOn]);
  const [entryPermission, setEntryPermission] = useState(existing?.entryPermission ?? false);
  const [issuer, setIssuer] = useState(existing?.issuer ?? '');
  const [stay, setStay] = useState(existing?.maxStay?.toString() ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!authorization || typeId || types.length !== 1) return;
    const type = types[0];
    setTypeId(type.id);
    setStay(type.defaultStay !== undefined ? String(type.defaultStay) : '');
    setEntries(type.defaultEntries ?? 'multiple');
    setPurpose(type.purposes[0]);
  }, [authorization, code, typeId, passport.type]);
  const isPermit = findDestination(code)?.base === 'permit';
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedType) {
      setError(`请从系统目录选择${noun}类型；未收录的类型暂不能录入。`);
      return;
    }
    if (selectedType.issuerChoices && !selectedType.issuerChoices.includes(issuer)) {
      setError('请选择居留卡的实际签发国家。');
      return;
    }
    if (passport.type === 'hkmo' && !['HK', 'MO'].includes(code)) {
      setError('港澳通行证只能绑定香港、澳门的签注。');
      return;
    }
    if (['HK', 'MO'].includes(code) && passport.type !== 'hkmo') {
      setError('请将港澳签注录入到对应的港澳通行证下。');
      return;
    }
    if (
      !(purpose === 'both'
        ? selectedType.purposes.includes('tourism') && selectedType.purposes.includes('business')
        : selectedType.purposes.includes(purpose))
    ) {
      setError('所选用途不适用于这个签证类型。');
      return;
    }
    if (!Number.isFinite(dateValue(end))) {
      setError('请填写有效的到期日。');
      return;
    }
    if (start && (!Number.isFinite(dateValue(start)) || end <= start)) {
      setError('到期日必须晚于生效日。');
      return;
    }
    const maxStay = stay ? Number(stay) : null;
    if (
      selectedType.initialEntryMonths &&
      (!Number.isFinite(dateValue(initialDeadline)) ||
        (start && initialDeadline < start) ||
        initialDeadline > end)
    ) {
      setError('请填写签证有效期内的首次入境截止日。');
      return;
    }
    if (
      selectedType.initialEntryMonths &&
      firstEntered &&
      (!Number.isFinite(dateValue(firstEntered)) ||
        (start && firstEntered < start) ||
        firstEntered > initialDeadline)
    ) {
      setError('实际首次入境日期须在签证生效日与首次入境截止日之间。');
      return;
    }
    if (selectedType.destination === 'SCH' && maxStay !== null && maxStay > 90) {
      setError('申根短期签证允许停留天数不能超过90天。');
      return;
    }
    if (selectedType.id === 'SCH:C-LTV' && !schengenCountries.length) {
      setError('请按签证上注明的有效地区选择至少一个国家。');
      return;
    }
    if (maxStay !== null && (!Number.isInteger(maxStay) || maxStay <= 0 || maxStay > 3650)) {
      setError('可停留天数应为 1—3650 的整数。');
      return;
    }
    if (issuedOn && (!Number.isFinite(dateValue(issuedOn)) || issuedOn > end)) {
      setError('请输入有效的签发日');
      return;
    }
    onSave({
      id: existing?.id ?? crypto.randomUUID(),
      passportId: passport.id,
      destination: code,
      name: visaTypeName(selectedType),
      startsOn: start,
      ...(issuedOn ? { issuedOn } : {}),
      expiresOn: end,
      entries,
      purpose,
      maxStay,
      notes,
      isDemo: false,
      typeId: selectedType.id,
      issuer: selectedType.issuerChoices ? issuer : undefined,
      entryPermission:
        kind === 'residence' || selectedType.requiresEntryConfirmation
          ? entryPermission
          : undefined,
      schengenCountries: selectedType.id === 'SCH:C-LTV' ? schengenCountries : undefined,
      initialEntryDeadlineOn: selectedType.initialEntryMonths ? initialDeadline : undefined,
      firstEnteredOn: selectedType.initialEntryMonths && firstEntered ? firstEntered : undefined,
    });
  };
  return (
    <Dialog
      title={
        authorizationMode
          ? existing
            ? '编辑电子旅行授权'
            : '录入电子旅行授权'
          : isPermit
            ? existing
              ? '编辑签证 / 许可'
              : '添加签证 / 许可'
            : existing
              ? '编辑签证'
              : '添加签证'
      }
      onClose={onClose}
      wide
    >
      <form className="document-form" onSubmit={submit} onChange={() => setError('')}>
        <div className="form-passport">
          <ShieldCheck size={19} />
          <span>
            保存到证件文件夹
            <strong>
              <Flag code={passport.issuer} />
              {passport.name}
              {passport.identifier ? ` · ${passport.identifier}` : ''}
            </strong>
          </span>
        </div>
        <MotionList className="form-grid">
          <label key="destination">
            适用国家 / 地区
            <select
              aria-label="签证目的地"
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                setTypeId('');
                setEntryPermission(false);
              }}
            >
              {!findDestination(code) && <option value={code}>{code}（暂无政策记录）</option>}
              {[
                ...destinations.filter((item) => !isSchengenCountry(item.code)),
                schengenDestination,
              ]
                .filter(
                  (item) =>
                    item.code !== passport.issuer &&
                    (!authorization ||
                      visaTypesFor(item.code).some(
                        (type) =>
                          type.electronicAuthorization &&
                          (!type.documentTypes || type.documentTypes.includes(passport.type)),
                      )) &&
                    (passport.type !== 'hkmo' || ['HK', 'MO'].includes(item.code)),
                )
                .map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name}
                  </option>
                ))}
            </select>
          </label>
          <label key="visa-type">
            {authorizationMode ? '电子旅行授权类型' : '签证 / 许可类型'} <em>*</em>
            <select
              aria-label={authorizationMode ? '授权类型' : '签证类型'}
              value={typeId}
              required
              onChange={(event) => {
                const type = findVisaType(event.target.value);
                if (!type || type.destination !== code.split('-')[0]) return;
                setTypeId(type.id);
                manualInitialDeadlineRef.current = false;
                setFirstEntered('');
                setStay(type.defaultStay !== undefined ? String(type.defaultStay) : '');
                if (type.defaultEntries !== undefined) setEntries(type.defaultEntries);
                if (type.destination === 'SCH') setStay('90');
                if (['HK', 'MO'].includes(type.destination) && ['G', 'L', 'S'].includes(type.code))
                  setStay('7');
                setEntryPermission(false);
                if (
                  !(purpose === 'both'
                    ? type.purposes.includes('tourism') && type.purposes.includes('business')
                    : type.purposes.includes(purpose))
                )
                  setPurpose(type.purposes[0]);
              }}
            >
              <option value="">
                {types.length ? '请选择系统已收录的类型' : '该地区类型目录尚未收录'}
              </option>
              {types.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.label}
                </option>
              ))}
            </select>
          </label>
          {!types.length && (
            <p key="no-types" className="full-width form-note">
              该地区的签证类型正在核实，暂不能新增。已保存记录仍保留。
            </p>
          )}
          {existing && !selectedType && (
            <p key="unsupported-type" className="full-width form-note">
              这条旧记录的类型待确认，请选择实际签证对应的系统类型。
            </p>
          )}
          {selectedType && (
            <p key="type-source" className="full-width form-note">
              <a href={selectedType.source} target="_blank" rel="noreferrer">
                {authorizationMode ? '参考授权类型来源' : '参考签证类型来源'}
              </a>
            </p>
          )}
          <label key="issued-on">
            签发日（选填）
            <input
              type="date"
              aria-label="授权签发日"
              value={issuedOn}
              max={end || undefined}
              onChange={(event) => setIssuedOn(event.target.value)}
            />
            <small>总有效期要求按签发日计算。</small>
          </label>
          {selectedType?.issuerChoices && (
            <label key="issuer">
              实际签发国家 <em>*</em>
              <select
                aria-label="实际签发国家"
                value={issuer}
                required
                onChange={(event) => setIssuer(event.target.value)}
              >
                <option value="">请选择签发国家</option>
                {selectedType.issuerChoices.map((code) => (
                  <option key={code} value={code}>
                    {findDestination(code)?.name ?? code}
                  </option>
                ))}
              </select>
            </label>
          )}
          {selectedType?.notes?.map((note) => (
            <p className="full-width form-note" key={note}>
              {note}
            </p>
          ))}
          <label key="starts-on">
            生效日{' '}
            <small>
              {(selectedType?.singleEntryValidity && entries === 'single') ||
              selectedType?.validitySuggestion ||
              selectedType?.initialEntryMonths
                ? '按签发日期填写'
                : '可稍后补充'}
            </small>
            <input
              aria-label={`${noun}生效日`}
              type="date"
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
          </label>
          <label key="expires-on">
            {selectedType?.validityBasis === 'entry' ? '入境截止日' : '到期日'} <em>*</em>
            {selectedType?.validityBasis === 'entry' && <small>入境后按允许停留天数计算</small>}
            <input
              aria-label={`${noun}到期日`}
              ref={expiryInput}
              type="date"
              value={end}
              required
              onChange={(event) => {
                manualExpiryRef.current = !!event.target.value;
                setEnd(event.target.value);
                setAutoExpiry('');
              }}
            />
          </label>
          {selectedType?.initialEntryMonths && (
            <>
              <label key="initial-deadline">
                首次入境截止日 <em>*</em>
                <small>自动预填，可按实际签证修改</small>
                <input
                  aria-label="首次入境截止日"
                  ref={deadlineInput}
                  type="date"
                  required
                  value={initialDeadline}
                  onChange={(event) => {
                    manualInitialDeadlineRef.current = !!event.target.value;
                    setInitialDeadline(event.target.value);
                  }}
                />
              </label>
              <label key="first-entry">
                已首次入境日期 <small>尚未使用可留空</small>
                <input
                  aria-label="已首次入境日期"
                  type="date"
                  value={firstEntered}
                  onChange={(event) => setFirstEntered(event.target.value)}
                />
              </label>
            </>
          )}
          <label key="entries">
            允许入境次数
            <select
              aria-label="允许入境次数"
              value={entries === 'used' ? 'single' : entries}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'multiple' || value === 'single') setEntries(value);
              }}
            >
              <option
                value="multiple"
                disabled={
                  !!selectedType?.allowedEntries &&
                  !selectedType.allowedEntries.includes('multiple')
                }
              >
                多次
              </option>
              <option
                value="single"
                disabled={
                  !!selectedType?.allowedEntries && !selectedType.allowedEntries.includes('single')
                }
              >
                单次
              </option>
            </select>
          </label>
          <label key="purpose">
            旅行用途
            <select
              aria-label="签证旅行用途"
              value={purpose}
              onChange={(event) => {
                const value = event.target.value;
                if (isVisaPurpose(value)) {
                  setPurpose(value);
                }
              }}
            >
              {TRAVEL_PURPOSES.filter(
                (purpose) => !selectedType || selectedType.purposes.includes(purpose),
              ).map((purpose) => (
                <option key={purpose} value={purpose}>
                  {PURPOSE_LABELS[purpose]}
                </option>
              ))}
              {(!selectedType ||
                (selectedType.purposes.includes('tourism') &&
                  selectedType.purposes.includes('business'))) && (
                <option value="both">旅游 / 商务</option>
              )}
            </select>
          </label>
          {selectedType?.id === 'SCH:C-LTV' && (
            <fieldset key="valid-regions" className="full-width schengen-country-picker">
              <legend>签证注明的有效地区</legend>
              {destinations
                .filter((item) => isSchengenCountry(item.code))
                .map((item) => (
                  <label key={item.code}>
                    <input
                      type="checkbox"
                      checked={schengenCountries.includes(item.code)}
                      onChange={(event) =>
                        setSchengenCountries(
                          event.target.checked
                            ? [...schengenCountries, item.code]
                            : schengenCountries.filter((code) => code !== item.code),
                        )
                      }
                    />
                    {item.name}
                  </label>
                ))}
            </fieldset>
          )}
          {(kind === 'residence' || selectedType?.requiresEntryConfirmation) && (
            <label key="entry-permission" className="full-width">
              <span>
                {selectedType?.requiresEntryConfirmation ? '配套证件' : '入境 / 再入境资格'}
              </span>
              <span className="residence-entry-choice">
                <input
                  type="checkbox"
                  aria-label={selectedType?.requiresEntryConfirmation ?? '已确认入境或再入境许可'}
                  checked={entryPermission}
                  onChange={(event) => setEntryPermission(event.target.checked)}
                />
                {selectedType?.requiresEntryConfirmation ??
                  '已确认该证件配合入境或再入境许可，可用于本次旅行'}
              </span>
            </label>
          )}
          <label key="max-stay" className="full-width">
            单次可停留天数 <small>不知道可以留空</small>
            {selectedType?.maxStayMonths && (
              <small>通常 {selectedType.maxStayMonths} 个日历月，以实际批准天数为准</small>
            )}
            <input
              aria-label="单次可停留天数"
              type="number"
              min={1}
              max={3650}
              step={1}
              placeholder="例如 30"
              value={stay}
              onChange={(event) => setStay(event.target.value)}
            />
          </label>
          <label key="notes" className="full-width">
            备注
            <textarea
              aria-label="签证备注"
              rows={2}
              maxLength={2000}
              placeholder="记录需要留意的条件"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
        </MotionList>
        <Reveal
          show={
            !start ||
            (!stay &&
              !(
                selectedType?.electronicAuthorization &&
                (selectedType.maxStayLimit || selectedType.maxStayMonths)
              ))
          }
        >
          <div className="form-note">
            <Info size={16} />
            <span>生效日或停留天数缺失时，地图会显示待确认；有效期比例不会猜测。</span>
          </div>
        </Reveal>
        <Reveal show={!!error}>
          <p role="alert" className="inline-error">
            {error}
          </p>
        </Reveal>
        <div className="form-footer">
          <span>
            <FileCheck2 size={14} />
            {storageLabel}
          </span>
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button className="button primary" type="submit">
            {authorizationMode ? '保存授权' : '保存签证'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function PassportForm({
  passport,
  initialType = 'ordinary',
  passports,
  onSave,
  onClose,
}: {
  passport?: Passport;
  initialType?: Passport['type'];
  passports: Passport[];
  onSave: (passport: Passport) => void;
  onClose: () => void;
}) {
  const [end, setEnd] = useState(passport?.expiresOn ?? '');
  const [issuedOn, setIssuedOn] = useState(passport?.issuedOn ?? '');
  const [birthOn, setBirthOn] = useState(passport?.birthOn ?? '');
  const [documentType, setDocumentType] = useState<Passport['type']>(passport?.type ?? initialType);
  const documentDefinition = TRAVEL_DOCUMENT_TYPES.find((item) => item.type === documentType)!;
  const issuer = passport?.issuer ?? documentDefinition.issuer;
  const [identifier, setIdentifier] = useState(passport?.identifier ?? '');
  const [error, setError] = useState('');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = identifier.trim();
    if (!trimmed) {
      setError('请输入证件识别名称');
      return;
    }
    if (
      passports.some(
        (item) =>
          item.id !== passport?.id &&
          item.issuer === issuer &&
          item.identifier?.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase(),
      )
    ) {
      setError('该识别名称已用于另一张旅行证件');
      return;
    }
    if (!Number.isFinite(dateValue(end))) {
      setError('请输入有效的证件到期日');
      return;
    }
    if (birthOn && (!Number.isFinite(dateValue(birthOn)) || birthOn > todayInShanghai())) {
      setError('请输入有效的出生日期');
      return;
    }
    if (
      issuedOn &&
      (!Number.isFinite(dateValue(issuedOn)) || issuedOn > end || issuedOn > todayInShanghai())
    ) {
      setError('请输入有效的证件签发日');
      return;
    }
    onSave({
      id: passport?.id ?? crypto.randomUUID(),
      issuer,
      type: documentType,
      name: documentDefinition.name,
      identifier: trimmed,
      ...(issuedOn ? { issuedOn } : {}),
      ...(birthOn ? { birthOn } : {}),
      expiresOn: end,
    });
  };
  return (
    <Dialog title={passport ? '编辑证件' : '添加证件'} onClose={onClose}>
      <form className="document-form" onSubmit={submit} onChange={() => setError('')}>
        <div className="form-passport">
          <Flag code={issuer} />
          <select
            className="document-type-select"
            aria-label="旅行证件类型"
            value={documentType}
            disabled={!!passport}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'hkmo' || value === 'hksar' || value === 'ordinary')
                setDocumentType(value);
            }}
          >
            {TRAVEL_DOCUMENT_TYPES.map((item) => (
              <option key={item.type} value={item.type}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
        <label className="standalone-label">
          证件识别名称
          <input
            aria-label="证件识别名称"
            value={identifier}
            required
            maxLength={80}
            placeholder="证件号或自定义名称"
            onChange={(event) => setIdentifier(event.target.value)}
          />
        </label>
        <label className="standalone-label">
          证件签发日（选填）
          <input
            type="date"
            aria-label="证件签发日"
            value={issuedOn}
            max={todayInShanghai()}
            onChange={(event) => setIssuedOn(event.target.value)}
          />
        </label>
        <label className="standalone-label">
          证件到期日
          <input
            type="date"
            aria-label="证件到期日"
            value={end}
            required
            onChange={(event) => setEnd(event.target.value)}
          />
        </label>
        <label className="standalone-label">
          持有人出生日期（选填）
          <input
            type="date"
            aria-label="持有人出生日期"
            value={birthOn}
            max={todayInShanghai()}
            onChange={(event) => setBirthOn(event.target.value)}
          />
          <small>用于匹配有年龄条件的免签政策。</small>
        </label>
        <Reveal show={!!error}>
          <p className="inline-error" role="alert">
            {error}
          </p>
        </Reveal>
        <div className="form-footer">
          <button type="button" className="button secondary" onClick={onClose}>
            取消
          </button>
          <button className="button primary" type="submit">
            保存证件
          </button>
        </div>
      </form>
    </Dialog>
  );
}
