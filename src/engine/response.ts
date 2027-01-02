/** 评估引擎 v2 响应结构运行时校验器 */
import { object } from '../model/v2';
import type { EligibilityV2Response } from './contracts';
export function parseEligibilityResponse(value: unknown): EligibilityV2Response | null {
  if (
    !object(value) ||
    typeof value.publicationId !== 'string' ||
    value.engineVersion !== '2.0' ||
    typeof value.evaluatedAt !== 'string' ||
    !Array.isArray(value.results) ||
    value.results.length > 300
  )
    return null;
  if (
    !value.results.every(
      (r: unknown) =>
        object(r) &&
        typeof r.destinationId === 'string' &&
        (r.suggestedPathId === null || typeof r.suggestedPathId === 'string') &&
        Array.isArray(r.paths) &&
        r.paths.every((p: unknown) => {
          if (
            !object(p) ||
            !['id', 'destinationId', 'routeId', 'documentId', 'mapStatus'].every(
              (k) => typeof p[k] === 'string',
            ) ||
            (p.authorizationId !== null && typeof p.authorizationId !== 'string') ||
            ![
              'eligible',
              'conditionally_available',
              'required_action',
              'not_applicable',
              'unknown',
            ].includes(String(p.state)) ||
            typeof p.enabled !== 'boolean' ||
            ![
              'visa_free',
              'held_authorization',
              'third_country',
              'arrival',
              'advance_application',
              'domestic',
            ].includes(String(p.kind)) ||
            !['reviewed', 'partial', 'conflict', 'uncovered'].includes(String(p.coverage))
          )
            return false;
          if (p.purposeId !== undefined && typeof p.purposeId !== 'string') return false;
          if (p.credentialRequirement !== undefined) {
            const requirement = p.credentialRequirement;
            if (
              !object(requirement) ||
              typeof requirement.name !== 'string' ||
              typeof requirement.description !== 'string' ||
              (requirement.flagCode !== undefined && typeof requirement.flagCode !== 'string') ||
              (requirement.applicationMethod !== undefined &&
                typeof requirement.applicationMethod !== 'string')
            )
              return false;
          }
          const strings = (x: unknown): boolean =>
            Array.isArray(x) && x.every((i: unknown) => typeof i === 'string');
          return (
            strings(p.requiredAuthorizationTypeIds) &&
            strings(p.sourceIds) &&
            Array.isArray(p.notes) &&
            p.notes.every(
              (n: unknown) =>
                object(n) &&
                typeof n.text === 'string' &&
                ['document', 'authorization', 'path'].includes(String(n.target)),
            ) &&
            Array.isArray(p.conditions) &&
            p.conditions.every((c: unknown) => {
              if (
                !object(c) ||
                typeof c.code !== 'string' ||
                typeof c.message !== 'string' ||
                !['pass', 'fail', 'unknown', 'not_applicable'].includes(String(c.state)) ||
                !object(c.target) ||
                !['document', 'authorization', 'path'].includes(String(c.target.kind)) ||
                typeof c.target.id !== 'string' ||
                !strings(c.sourceIds)
              )
                return false;
              if (c.input === undefined) return true;
              return (
                object(c.input) &&
                (c.input.kind === 'confirmation'
                  ? typeof c.input.code === 'string'
                  : c.input.kind === 'date'
                    ? typeof c.input.field === 'string'
                    : c.input.kind === 'history' &&
                      typeof c.input.setId === 'string' &&
                      typeof c.input.from === 'string' &&
                      typeof c.input.until === 'string')
              );
            })
          );
        }),
    )
  )
    return null;
  return value as unknown as EligibilityV2Response;
}
