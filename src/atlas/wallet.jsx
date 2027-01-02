/**
 * 证件与签证管理模块（用于个人中心「我的信息」）：
 * 支持大陆居民基础出入境证件开关与有效期编辑、以及已有他国签证的录入与智能默认值填充。
 */
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { bundle } from './resources.jsx';
import { day, dat, DocCover, FlagImg, profiles, shortName, toggleItem } from './shared.jsx';
import { icon, Icon } from './art.jsx';
import { addDays } from '../atlasHelpers.ts';

const POPULAR_VISA_DESTS = ['US', 'SCH', 'JP', 'GB', 'KR', 'CA', 'AU', 'SG', 'HK', 'MO', 'TW'];
const MAINLAND_INTL_TYPES = new Set(['ordinary', 'hkmo']);

// 仅覆盖常见签发形态明确的类型；因人而异的类别留空不臆测
const VISA_KNOWN_DEFAULTS = {
  'US:B-1': { entries: 'multiple', stay: 180 },
  'US:B-2': { entries: 'multiple', stay: 180 },
  'US:B1/B2': { entries: 'multiple', stay: 180 },
  'US:C-1': { entries: 'single', stay: 29 },
  'US:F-1': { entries: 'multiple', stay: null },
  'US:M-1': { entries: 'multiple', stay: null },
  'US:J-1': { entries: 'multiple', stay: null },
  'US:H-1B': { entries: 'multiple', stay: null },
  'US:L-1': { entries: 'multiple', stay: null },
  'US:IR1': { entries: 'single', stay: null },
  'US:CR1': { entries: 'single', stay: null },
  'SCH:C': { entries: 'single', stay: 90 },
  'SCH:C-LTV': { entries: 'single', stay: 90 },
  'SCH:RESIDENCE-CARD': { entries: 'multiple', stay: 90 },
  'SCH:EU-FAMILY-CARD': { entries: 'multiple', stay: 90 },
  'GL:SHORT-STAY': { entries: 'single', stay: 90 },
  'GL:ENTRY-PERMIT': { entries: 'single', stay: 90 },
  'JP:短期滞在-观光': { entries: 'single', stay: 15 },
  'JP:短期滞在-商务': { entries: 'single', stay: 15 },
  'JP:留学': { entries: 'single', stay: null },
  'JP:技術・人文知識・国際業務': { entries: 'single', stay: null },
  'JP:家族滞在': { entries: 'single', stay: null },
  'JP:日本人の配偶者等': { entries: 'single', stay: null },
  'JP:留学:residence': { entries: 'multiple', stay: null },
  'JP:技術・人文知識・国際業務:residence': { entries: 'multiple', stay: null },
  'KR:C-3-9': { entries: 'single', stay: 90 },
  'HK:G': { entries: 'single', stay: 7 },
  'HK:L': { entries: 'single', stay: 7 },
  'HK:S': { entries: 'multiple', stay: 7 },
  'HK:T': { entries: 'single', stay: 90 },
  'MO:G': { entries: 'single', stay: 7 },
  'MO:L': { entries: 'single', stay: 7 },
  'MO:S': { entries: 'multiple', stay: 7 },
  'MO:T': { entries: 'single', stay: 90 },
  'TW:ENTRY-TOURISM': { entries: 'single', stay: 15 },
  'VN:EVISA': { entries: 'single', stay: 90 },
  'PH:9(a-1)': { entries: 'single', stay: 30 },
  'PH:9(a-2)': { entries: 'single', stay: 30 },
  'PH:9(f)': { entries: 'multiple', stay: null },
  'PH:9(g)': { entries: 'multiple', stay: null },
  'BH:VOA': { entries: 'single', stay: 14 },
  'AE:TOURIST-30': { entries: 'single', stay: 30 },
  'AE:TOURIST-60': { entries: 'single', stay: 60 },
  'BT:TOURIST': { entries: 'single', stay: 90 },
  'CI:EVISA': { entries: 'multiple', stay: 90 },
  'KE:eTA': { entries: 'single', stay: 90 },
  'KN:eTA': { entries: 'single', stay: 90 },
  'MP:EVS-TAP': { entries: 'single', stay: 14 },
  'MZ:eTA': { entries: 'single', stay: 30 },
  'ZA:ETA': { entries: 'single', stay: 90 },
  'SO:eTA': { entries: 'single', stay: 30 },
  'IR:B': { entries: 'single', stay: 30 },
  'IR:A': { entries: 'single', stay: 30 },
  'IR:G': { entries: 'single', stay: 7 },
  'LB:TOURIST-VISIT': { entries: 'single', stay: 30 },
  'BD:T': { entries: 'single', stay: 30 },
  'TJ:EVISA': { entries: 'single', stay: 60 },
  'TJ:T': { entries: 'single', stay: 45 },
  'TJ:TR': { entries: 'single', stay: 3 },
  'TJ:ID': { entries: 'multiple', stay: null },
  'KG:TS': { entries: 'single', stay: 30 },
  'KG:TR': { entries: 'single', stay: 3 },
  'KG:DN': { entries: 'multiple', stay: null },
  'GE:T': { entries: 'single', stay: 10 },
};

function inferVisaDefaults(type, preferredEntries = null, fallbackEntries = null) {
  if (!type) return { entries: null, stay: '' };
  const def = type.definition ?? {};
  const known = VISA_KNOWN_DEFAULTS[type.id];
  const entries =
    def.defaultEntries ??
    (def.allowedEntries?.length === 1 ? def.allowedEntries[0] : null) ??
    known?.entries ??
    null;
  const effectiveEntries = preferredEntries || entries || fallbackEntries;
  const stayNum =
    def.defaultStay ??
    (effectiveEntries === 'single' && def.singleEntryStayLimit ? def.singleEntryStayLimit : null) ??
    def.maxStayLimit ??
    (def.maxStayMonths ? def.maxStayMonths * 30 : null) ??
    (known ? known.stay : null);
  return {
    entries,
    stay: stayNum != null ? String(stayNum) : '',
  };
}

function resolveBoundDoc(type) {
  const allowed = type?.definition?.documentTypes ?? [];
  if (allowed.includes('hkmo') && !allowed.includes('ordinary')) return 'permit';
  if (type?.destination === 'HK' || type?.destination === 'MO') return 'permit';
  return 'passport-cn';
}

function PassportDocumentsTab({ ids, setIds, expires, setExpires }) {
  const [editingId, setEditingId] = useState(null);
  const editingDoc = editingId ? profiles.find((d) => d.id === editingId) : null;

  if (editingDoc) {
    const expiryVal = expires[editingDoc.id] || '';
    return (
      <div className="docSubmenu">
        <button type="button" className="docSubBack" onClick={() => setEditingId(null)}>
          {icon(ChevronLeft, 16)}
          返回证件列表
        </button>
        <div className="docSubCard">
          <DocCover type={editingDoc.type} />
          <div className="grow">
            <b>{editingDoc.name}</b>
            <small>
              {editingDoc.domesticOnly ? '国内行程默认适用' : '用于自动校验出入境证件有效期要求'}
            </small>
          </div>
        </div>
        <label className="field docSubField">
          <span>有效期至{editingDoc.domesticOnly ? '（选填）' : ''}</span>
          <input
            aria-label={editingDoc.name + '有效期至'}
            type="date"
            required={!editingDoc.domesticOnly}
            value={expiryVal}
            onChange={(ev) => setExpires({ ...expires, [editingDoc.id]: ev.target.value })}
          />
        </label>
        {editingDoc.domesticOnly && expiryVal && (
          <button
            type="button"
            className="link docSubClear"
            onClick={() => setExpires({ ...expires, [editingDoc.id]: '' })}
          >
            清除有效期
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="docList">
      {profiles.map((d) => {
        const pinned = !!d.domesticOnly;
        const checked = pinned || ids.includes(d.id);
        const expiryVal = expires[d.id] || '';
        const missing = checked && !pinned && !expiryVal;
        const subtitle = checked
          ? expiryVal
            ? '有效至 ' + dat(expiryVal)
            : pinned
              ? '国内行程默认适用'
              : '请设置有效期'
          : '';
        return (
          <div className="docRow" key={d.id}>
            <button
              type="button"
              className="docRowMain"
              onClick={() => {
                if (!checked) setIds(toggleItem(ids, d.id));
                setEditingId(d.id);
              }}
            >
              <DocCover type={d.type} />
              <div className="grow">
                <b>{d.name}</b>
                {subtitle && <small className={missing ? 'docMissing' : ''}>{subtitle}</small>}
              </div>
              {checked && <span className="docRowChev">{icon(ChevronRight, 16)}</span>}
            </button>
            <input
              type="checkbox"
              aria-label={'启用' + d.name}
              checked={checked}
              disabled={pinned}
              onChange={() => {
                if (pinned) return;
                const nextIds = toggleItem(ids, d.id);
                setIds(nextIds);
                if (nextIds.includes(d.id) && !expiryVal) {
                  setEditingId(d.id);
                }
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

function VisaSubModule({ a, ids, setIds, include, setInclude }) {
  const authTypes = bundle.authorizationTypes ?? [];
  const destinations = useMemo(() => {
    const destSet = new Set();
    for (const t of authTypes) {
      const allowed = t.definition?.documentTypes;
      if (allowed && !allowed.some((dt) => MAINLAND_INTL_TYPES.has(dt))) continue;
      destSet.add(t.destination);
    }
    return [...destSet].sort((l, r) => {
      const li = POPULAR_VISA_DESTS.indexOf(l);
      const ri = POPULAR_VISA_DESTS.indexOf(r);
      if (li >= 0 && ri >= 0) return li - ri;
      if (li >= 0) return -1;
      if (ri >= 0) return 1;
      return shortName(l).localeCompare(shortName(r), 'zh-CN');
    });
  }, [authTypes]);

  const isMainlandAuthType = (t, targetDest) => {
    if (targetDest && t.destination !== targetDest) return false;
    const allowed = t.definition?.documentTypes;
    return !allowed || allowed.some((dt) => MAINLAND_INTL_TYPES.has(dt));
  };

  const [adding, setAdding] = useState(false);
  const [dest, setDest] = useState(() => destinations[0] || 'US');
  const typesForDest = useMemo(
    () => authTypes.filter((t) => isMainlandAuthType(t, dest)),
    [authTypes, dest],
  );
  const [typeId, setTypeId] = useState(() => typesForDest[0]?.id || '');
  const chosenType = typesForDest.find((t) => t.id === typeId) ?? typesForDest[0];
  const autoDocId = resolveBoundDoc(chosenType);
  const autoDocName = profiles.find((p) => p.id === autoDocId)?.name || '中国护照';
  const [vFrom, setVFrom] = useState(day);
  const [vUntil, setVUntil] = useState(addDays(day, 365));
  const initialDefaults = inferVisaDefaults(chosenType);
  const [allowance, setAllowance] = useState(initialDefaults.entries || 'multiple');
  const [stayDays, setStayDays] = useState(initialDefaults.stay);
  const [allowanceDirty, setAllowanceDirty] = useState(false);
  const [stayDirty, setStayDirty] = useState(false);
  const [vErr, setVErr] = useState('');

  const applySmartDefaults = (nextType, force = false) => {
    const next = inferVisaDefaults(
      nextType,
      !force && allowanceDirty ? allowance : null,
      allowance,
    );
    if ((force || !allowanceDirty) && next.entries) setAllowance(next.entries);
    if (force || !stayDirty) setStayDays(next.stay);
  };

  const openAddForm = () => {
    setAllowanceDirty(false);
    setStayDirty(false);
    applySmartDefaults(chosenType, true);
    setVErr('');
    setAdding(true);
  };

  const pickDest = (nextDest) => {
    setDest(nextDest);
    const list = authTypes.filter((t) => isMainlandAuthType(t, nextDest));
    const first = list[0];
    setTypeId(first?.id || '');
    applySmartDefaults(first);
    setVErr('');
  };

  const pickType = (nextTypeId) => {
    setTypeId(nextTypeId);
    const item = typesForDest.find((t) => t.id === nextTypeId);
    applySmartDefaults(item);
    setVErr('');
  };

  const changeAllowance = (nextAllowance) => {
    setAllowance(nextAllowance);
    setAllowanceDirty(true);
    if (!stayDirty && chosenType?.definition?.singleEntryStayLimit) {
      const next = inferVisaDefaults(chosenType, nextAllowance);
      setStayDays(next.stay);
    }
  };

  const changeStayDays = (nextStay) => {
    setStayDays(nextStay);
    setStayDirty(true);
  };

  const submitVisa = () => {
    if (!chosenType) {
      setVErr('请选择签证类型');
      return;
    }
    if (!vFrom || !vUntil || vUntil < vFrom) {
      setVErr('请填写正确的生效与到期日期');
      return;
    }
    const parsedStay = stayDays.trim() ? Number(stayDays) : null;
    if (
      parsedStay !== null &&
      (!Number.isInteger(parsedStay) || parsedStay < 1 || parsedStay > 3650)
    ) {
      setVErr('停留天数需为 1 至 3650 的整数');
      return;
    }
    if (setIds && !ids.includes(autoDocId)) {
      setIds([...ids, autoDocId]);
    }
    a.saveVisa({
      id: crypto.randomUUID(),
      typeId: chosenType.id,
      boundDocumentId: autoDocId,
      issuerId: chosenType.issuer || chosenType.destination,
      validFrom: vFrom,
      validUntil: vUntil,
      entryAllowance: allowance,
      perEntryStayDays: parsedStay,
      label: chosenType.label,
      issuedOn: vFrom,
    });
    setInclude(true);
    setAdding(false);
    setAllowanceDirty(false);
    setStayDirty(false);
    setVErr('');
  };

  return (
    <div className="visaModule">
      <label className="choice">
        在地图与行程中计入已有签证
        <input
          type="checkbox"
          checked={include}
          onChange={(e) => {
            const checked = e.target.checked;
            setInclude(checked);
            a.setQuery((q) => ({ ...q, include: checked }));
          }}
        />
      </label>
      {(a.visas ?? []).length === 0 && !adding && (
        <p className="empty">还没有录入签证、签注或居留许可</p>
      )}
      {(a.visas ?? []).map((v) => {
        const type = authTypes.find((t) => t.id === v.typeId);
        const docName = profiles.find((p) => p.id === v.boundDocumentId)?.name || '中国护照';
        const flagCode =
          type?.destination === 'SCH' ? 'EU' : type?.destination || v.issuerId || 'US';
        return (
          <div key={v.id} className="visaCard">
            <FlagImg code={flagCode} />
            <div className="grow">
              <b>{v.label || type?.label || v.typeId}</b>
              <small>
                {docName}　有效至 {dat(v.validUntil)}　
                {v.entryAllowance === 'multiple' ? '多次' : '单次'}
              </small>
            </div>
            <Icon symbol={Trash2} label="移除签证" action={() => a.deleteVisa(v.id)} />
          </div>
        );
      })}
      {adding ? (
        <div className="visaForm">
          <label className="field">
            目的地
            <select value={dest} onChange={(e) => pickDest(e.target.value)}>
              {destinations.map((code) => (
                <option key={code} value={code}>
                  {shortName(code)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            签证或签注类型
            <select value={chosenType?.id || ''} onChange={(e) => pickType(e.target.value)}>
              {typesForDest.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <p className="autoBindHint">自动关联证件：{autoDocName}</p>
          <div className="dates">
            <label>
              生效日期
              <input type="date" value={vFrom} onChange={(e) => setVFrom(e.target.value)} />
            </label>
            <label>
              有效期至
              <input type="date" value={vUntil} onChange={(e) => setVUntil(e.target.value)} />
            </label>
          </div>
          <div className="dates">
            <label>
              入境次数
              <select value={allowance} onChange={(e) => changeAllowance(e.target.value)}>
                <option value="multiple">多次入境</option>
                <option value="single">单次入境</option>
              </select>
            </label>
            <label>
              单次停留天数（可选）
              <input
                type="number"
                min="1"
                max="3650"
                placeholder="如 30"
                value={stayDays}
                onChange={(e) => changeStayDays(e.target.value)}
              />
            </label>
          </div>
          {vErr && <p className="warn">{vErr}</p>}
          <div className="visaFormActions">
            <button
              type="button"
              className="light"
              onClick={() => {
                setAdding(false);
                setAllowanceDirty(false);
                setStayDirty(false);
              }}
            >
              取消
            </button>
            <button type="button" className="primary" onClick={submitVisa}>
              保存
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="light addVisaBtn" onClick={openAddForm}>
          {icon(Plus, 16)} 录入已有签证或签注
        </button>
      )}
    </div>
  );
}

export { PassportDocumentsTab, VisaSubModule };
