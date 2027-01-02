/** 旧版离线 JSON 归档导入规划器（保留用于历史迁移单元测试） */
import { mergeArchiveContext } from './model/mergeContext';
import type { AppData, Passport, Visa } from './domain';
import { parseAppData } from './domain';

export type ImportMode = 'merge' | 'replace';
export interface ImportPlan {
  data: AppData;
  addedDocuments: number;
  addedAuthorizations: number;
  copiedConflicts: number;
}

function sameDocument(left: Passport, right: Passport): boolean {
  return (
    left.type === right.type &&
    left.issuer === right.issuer &&
    left.name === right.name &&
    left.identifier === right.identifier &&
    left.birthOn === right.birthOn &&
    left.issuedOn === right.issuedOn &&
    left.expiresOn === right.expiresOn
  );
}

function sameAuthorization(left: Visa, right: Visa): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every(
    (key) => JSON.stringify(left[key as keyof Visa]) === JSON.stringify(right[key as keyof Visa]),
  );
}

export function planArchiveImport(
  current: AppData,
  incoming: AppData,
  mode: ImportMode,
  createId: () => string = () => crypto.randomUUID(),
): ImportPlan {
  if (mode === 'replace')
    return {
      data: incoming,
      addedDocuments: incoming.passports.length,
      addedAuthorizations: incoming.visas.length,
      copiedConflicts: 0,
    };
  const passports = [...current.passports];
  const visas = [...current.visas];
  const documentIds = new Set([...passports, ...incoming.passports].map((item) => item.id));
  const authorizationIds = new Set([...visas, ...incoming.visas].map((item) => item.id));
  const mapping = new Map<string, string>();
  const authorizationMapping = new Map<string, string>();
  let copiedConflicts = 0;
  const uniqueId = (used: Set<string>): string => {
    let id = createId();
    while (used.has(id)) id = createId();
    return id;
  };
  for (const document of incoming.passports) {
    const existing = passports.find((item) => item.id === document.id);
    if (existing && sameDocument(existing, document)) {
      mapping.set(document.id, existing.id);
      continue;
    }
    const id = existing ? uniqueId(documentIds) : document.id;
    if (existing) copiedConflicts++;
    let identifier = document.identifier;
    let suffix = 1;
    const labelTaken = (label: string | undefined) =>
      label !== undefined &&
      passports.some(
        (item) =>
          item.issuer === document.issuer &&
          item.identifier?.trim().toLocaleLowerCase() === label.trim().toLocaleLowerCase(),
      );
    while (labelTaken(identifier)) {
      const ending = `（导入${suffix++}）`;
      identifier = `${(document.identifier ?? '').slice(0, 80 - ending.length)}${ending}`;
    }
    passports.push({ ...document, id, ...(identifier === undefined ? {} : { identifier }) });
    documentIds.add(id);
    mapping.set(document.id, id);
  }
  for (const authorization of incoming.visas) {
    const passportId = mapping.get(authorization.passportId);
    if (!passportId) throw new Error('备份中的授权缺少所属旅行证件');
    const mapped = { ...authorization, passportId };
    const existing = visas.find((item) => item.id === authorization.id);
    if (existing && sameAuthorization(existing, mapped)) {
      authorizationMapping.set(authorization.id, existing.id);
      continue;
    }
    const id = existing ? uniqueId(authorizationIds) : authorization.id;
    if (existing) copiedConflicts++;
    visas.push({ ...mapped, id });
    authorizationIds.add(id);
    authorizationMapping.set(authorization.id, id);
  }
  const normalized =
    current.normalized || incoming.normalized
      ? mergeArchiveContext(
          current,
          incoming,
          { ...current, passports, visas },
          mapping,
          authorizationMapping,
          createId,
        )
      : undefined;
  const data = parseAppData({
    ...current,
    passports,
    visas,
    ...(normalized ? { normalized } : {}),
  });
  if (!data) throw new Error('合并后超过档案容量，或包含无效记录；请选择替换或缩减备份');
  return {
    data,
    addedDocuments: passports.length - current.passports.length,
    addedAuthorizations: visas.length - current.visas.length,
    copiedConflicts,
  };
}
