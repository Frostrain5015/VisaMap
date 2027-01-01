import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { bundle, RES } from './resources.jsx';
import { day, dat, FlagImg, profiles, shortName, toggleItem } from './shared.jsx';
import { icon, Icon } from './art.jsx';
import { addDays } from '../domain.ts';

const POPULAR_VISA_DESTS = ['US', 'SCH', 'JP', 'GB', 'KR', 'CA', 'AU', 'SG', 'HK', 'MO', 'TW'];

function PassportDocumentsTab({ ids, setIds, expires, setExpires }) {
  return (
    <>
      {profiles.map((d) => (
        <label className="choice" key={d.id}>
          <img src={RES.docs[d.type]} alt="" />
          <b>{d.name}</b>
          <input
            type="checkbox"
            checked={ids.includes(d.id)}
            onChange={() => setIds(toggleItem(ids, d.id))}
          />
        </label>
      ))}
      {profiles
        .filter((p) => ids.includes(p.id))
        .map((p) => (
          <label key={p.id} className="choice">
            {p.name}有效期至
            <input
              aria-label={p.name + '有效期至'}
              type="date"
              required
              value={expires[p.id] || ''}
              onChange={(ev) => setExpires({ ...expires, [p.id]: ev.target.value })}
            />
          </label>
        ))}
      {!ids.length && <p className="warn">至少选择一张证件</p>}
    </>
  );
}

function VisaSubModule({ a, ids, include, setInclude }) {
  const authTypes = bundle.authorizationTypes ?? [];
  const selectedProfiles = profiles.filter((p) => ids.includes(p.id));
  const selectedDocTypes = new Set(selectedProfiles.map((p) => p.type));
  const idKey = ids.join(',');

  const destinations = useMemo(() => {
    const destSet = new Set();
    for (const t of authTypes) {
      const allowed = t.definition?.documentTypes;
      if (allowed && !allowed.some((dt) => selectedDocTypes.has(dt))) continue;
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
  }, [authTypes, idKey]);

  const [adding, setAdding] = useState(false);
  const [dest, setDest] = useState(() => destinations[0] || 'US');
  const typesForDest = useMemo(
    () =>
      authTypes.filter((t) => {
        if (t.destination !== dest) return false;
        const allowed = t.definition?.documentTypes;
        return !allowed || allowed.some((dt) => selectedDocTypes.has(dt));
      }),
    [authTypes, dest, idKey],
  );
  const [typeId, setTypeId] = useState(() => typesForDest[0]?.id || '');
  const chosenType = typesForDest.find((t) => t.id === typeId) ?? typesForDest[0];
  const [boundDoc, setBoundDoc] = useState(() => selectedProfiles[0]?.id || 'passport-cn');
  const [vFrom, setVFrom] = useState(day);
  const [vUntil, setVUntil] = useState(addDays(day, 365));
  const [allowance, setAllowance] = useState('multiple');
  const [stayDays, setStayDays] = useState('');
  const [vErr, setVErr] = useState('');

  const pickDest = (nextDest) => {
    setDest(nextDest);
    const list = authTypes.filter((t) => {
      if (t.destination !== nextDest) return false;
      const allowed = t.definition?.documentTypes;
      return !allowed || allowed.some((dt) => selectedDocTypes.has(dt));
    });
    const first = list[0];
    setTypeId(first?.id || '');
    if (first?.definition?.defaultEntries) setAllowance(first.definition.defaultEntries);
    setStayDays(first?.definition?.defaultStay ? String(first.definition.defaultStay) : '');
    setVErr('');
  };

  const pickType = (nextTypeId) => {
    setTypeId(nextTypeId);
    const item = typesForDest.find((t) => t.id === nextTypeId);
    if (item?.definition?.defaultEntries) setAllowance(item.definition.defaultEntries);
    setStayDays(item?.definition?.defaultStay ? String(item.definition.defaultStay) : '');
    setVErr('');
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
    const docId = selectedProfiles.some((p) => p.id === boundDoc)
      ? boundDoc
      : selectedProfiles[0]?.id || 'passport-cn';
    a.saveVisa({
      id: crypto.randomUUID(),
      typeId: chosenType.id,
      boundDocumentId: docId,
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
        <p className="empty">还没有录入签证或居留许可</p>
      )}
      {(a.visas ?? []).map((v) => {
        const type = authTypes.find((t) => t.id === v.typeId);
        const docName = profiles.find((p) => p.id === v.boundDocumentId)?.name || '护照';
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
            签证目的地
            <select value={dest} onChange={(e) => pickDest(e.target.value)}>
              {destinations.map((code) => (
                <option key={code} value={code}>
                  {shortName(code)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            签证类型
            <select value={chosenType?.id || ''} onChange={(e) => pickType(e.target.value)}>
              {typesForDest.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          {selectedProfiles.length > 1 && (
            <label className="field">
              绑定证件
              <select value={boundDoc} onChange={(e) => setBoundDoc(e.target.value)}>
                {selectedProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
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
              <select value={allowance} onChange={(e) => setAllowance(e.target.value)}>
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
                onChange={(e) => setStayDays(e.target.value)}
              />
            </label>
          </div>
          {vErr && <p className="warn">{vErr}</p>}
          <div className="visaFormActions">
            <button type="button" className="light" onClick={() => setAdding(false)}>
              取消
            </button>
            <button type="button" className="primary" onClick={submitVisa}>
              保存签证
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="light addVisaBtn" onClick={() => setAdding(true)}>
          {icon(Plus, 16)} 录入已有签证或居留许可
        </button>
      )}
    </div>
  );
}

export { PassportDocumentsTab, VisaSubModule };
