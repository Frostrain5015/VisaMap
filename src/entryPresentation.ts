/** 入境评估结果前端排序与展示模型：决定默认推荐路径与列表可达状态 */
import type { AppData, Eligibility } from './domain';
import { STATUS } from './atlasHelpers';
import type { EvaluatedPath } from './engine/contracts';

// An unverified age exception or an expired waiver must not hide a current visa route.
function unverifiedException(p: EvaluatedPath) {
  return (
    p.kind === 'visa_free' &&
    p.state === 'conditionally_available' &&
    p.conditions.some(
      (c) => c.state === 'unknown' && (c.code === 'policy.window' || c.code === 'age.minimum'),
    )
  );
}

export const pathPriority = (p: EvaluatedPath) =>
  p.state === 'eligible' && p.enabled
    ? 0
    : unverifiedException(p)
      ? 2.5
      : p.state === 'conditionally_available'
        ? 1
        : p.state === 'required_action'
          ? 2
          : 3;
export function summarizePaths(paths: EvaluatedPath[], data: AppData): Eligibility {
  const ordered = [...paths]
    .filter((p) => p.enabled)
    .sort((a, b) => pathPriority(a) - pathPriority(b));
  const best = ordered[0];
  if (!best) return { status: 'unknown', label: '暂无规则数据', checks: [], reasons: [] };
  const applicableDoc = !best.conditions.some(
    (c) => c.code === 'document.applicable' && c.state === 'not_applicable',
  );
  let status: Eligibility['status'] = 'unknown';
  if (best.kind === 'domestic') status = 'home';
  else if (best.state === 'eligible')
    status = best.authorizationId
      ? data.trip.purpose === 'tourism'
        ? 'owned'
        : best.purposeId === 'study'
          ? 'study'
          : best.purposeId === 'work'
            ? 'work'
            : best.purposeId === 'business'
              ? 'business'
              : 'visit'
      : 'free';
  else if (best.state === 'required_action' && best.mapStatus in STATUS)
    status = best.mapStatus === 'owned' ? 'required' : (best.mapStatus as Eligibility['status']);
  return {
    status,
    label: !applicableDoc
      ? '不适用'
      : best.state === 'eligible'
        ? STATUS[status].label
        : best.state === 'conditionally_available'
          ? '入境条件待补充'
          : best.state === 'not_applicable'
            ? '未通过入境校验'
            : best.state === 'unknown'
              ? '暂无完整规则数据'
              : STATUS[status].label,
    documentApplicable: applicableDoc,
    visa: data.visas.find((v) => v.id === best.authorizationId),
    checks: best.conditions.filter((c) => c.state === 'pass').map((c) => c.message),
    reasons: best.conditions
      .filter((c) => c.state === 'fail' || c.state === 'unknown' || c.state === 'not_applicable')
      .map((c) => c.message),
  };
}

/** Only actual enabled visa-free routes qualify; missing data and failed checks do not. */
export function hasVisaFreePath(paths: readonly EvaluatedPath[]): boolean {
  return paths.some(
    (path) =>
      path.enabled &&
      !unverifiedException(path) &&
      path.kind === 'visa_free' &&
      (path.state === 'eligible' || path.state === 'conditionally_available'),
  );
}
