import { useEffect, useMemo, useState } from 'react';
import seedRaw from '../data/runtime/policy-bundle.json';
import { parsePolicyBundle } from './engine/schema';
import { parseEligibilityResponse } from './engine/response';
import { evaluateRoutes } from './engine/evaluate';
import type { EligibilityV2Response, PolicyBundle } from './engine/contracts';
import { migrateArchiveV1 } from './model/migrate';
import type { AppData } from './domain';
import type { ArchiveV2 } from './model/v2';
import { object } from './model/v2';
const seed = parsePolicyBundle(seedRaw);
if (!seed) throw new Error('Invalid bundled policy snapshot');
export interface PolicyAccount {
  active: boolean;
  ready: boolean;
  revision: number;
  csrf: string;
}
export function calculateSnapshot(
  bundle: PolicyBundle,
  archive: ArchiveV2,
  destinationIds: string[],
  documentIds: string[],
  tripOverrides?: Readonly<Record<string, { entryOn: string; exitOn: string }>>,
): EligibilityV2Response {
  const purposes =
    archive.preferences.trip.purposeId === 'other'
      ? ['business', 'study', 'work', 'residence', 'family', 'transit', 'other']
      : [archive.preferences.trip.purposeId];
  const paths = purposes.flatMap((purposeId) =>
    evaluateRoutes(
      bundle,
      {
        ...archive,
        preferences: {
          ...archive.preferences,
          includeAuthorizations:
            purposeId !== 'tourism' || archive.preferences.includeAuthorizations,
          trip: { ...archive.preferences.trip, purposeId },
        },
      },
      destinationIds,
      documentIds,
      tripOverrides,
    ).map((p) => ({ ...p, id: p.id + ':' + purposeId, purposeId })),
  );
  return {
    publicationId: 'local-preview',
    engineVersion: '2.0',
    evaluatedAt: new Date().toISOString(),
    results: destinationIds.map((destinationId) => {
      const items = paths.filter((p) => p.destinationId === destinationId);
      return {
        destinationId,
        paths: items,
        suggestedPathId: items.find((p) => p.state === 'eligible' && p.enabled)?.id ?? null,
      };
    }),
  };
}
export function useEntryPolicies(
  data: AppData,
  documentIds: string[],
  account: PolicyAccount,
  tripOverrides?: Readonly<Record<string, { entryOn: string; exitOn: string }>>,
) {
  const archive = useMemo(() => migrateArchiveV1(data), [data]);
  const queryKey = JSON.stringify({ archive, documentIds, account, tripOverrides });
  const [remote, setRemote] = useState<{
    key: string;
    response: EligibilityV2Response;
    bundle: PolicyBundle;
  } | null>(null);
  const [connection, setConnection] = useState('正在连接政策服务');
  const [pending, setPending] = useState(false);
  const [retryVersion, setRetryVersion] = useState(0);
  const local = useMemo(
    () =>
      calculateSnapshot(
        seed!,
        archive,
        seed!.destinations.map((d) => d.id),
        documentIds,
        tripOverrides,
      ),
    [archive, JSON.stringify(documentIds), JSON.stringify(tripOverrides)],
  );
  useEffect(() => {
    const controller = new AbortController();
    if (!documentIds.length) {
      setPending(false);
      setConnection('请选择旅行证件');
      return () => controller.abort();
    }
    if (account.active && !account.ready) {
      setPending(false);
      setConnection('档案同步中，当前显示本地预览');
      return () => controller.abort();
    }
    setConnection('正在更新入境路径');
    setPending(true);
    const timer = setTimeout(() => {
      // Bound the entire snapshot + evaluation transaction, including publication retries.
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
      void (async () => {
        try {
          for (let attempt = 0; attempt < 2; attempt++) {
            const catalogResponse = await fetch('/api/v1/policies/snapshot', {
              signal,
            });
            if (!catalogResponse.ok) throw new Error('政策服务暂不可用');
            const input: unknown = await catalogResponse.json();
            const bundle = object(input) ? parsePolicyBundle(input.bundle) : null;
            if (!object(input) || typeof input.publicationId !== 'string' || !bundle)
              throw new Error('政策目录校验失败');
            const common = {
              destinationIds: bundle.destinations.map((d) => d.id),
              documentIds,
              purposeSelection: data.trip.purpose === 'other' ? 'non-tourism' : 'specific',
            };
            const request = account.active
              ? {
                  ...common,
                  mode: 'account',
                  trip: archive.preferences.trip,
                  includeAuthorizations: data.trip.purpose !== 'tourism' || data.includeVisas,
                  expectedRevision: account.revision,
                  ...(tripOverrides ? { destinationTrips: tripOverrides } : {}),
                }
              : {
                  ...common,
                  mode: 'ephemeral',
                  archive: {
                    ...archive,
                    preferences: {
                      ...archive.preferences,
                      includeAuthorizations: data.trip.purpose !== 'tourism' || data.includeVisas,
                    },
                  },
                  ...(tripOverrides ? { destinationTrips: tripOverrides } : {}),
                };
            const response = await fetch('/api/v1/eligibility/map', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json',
                ...(account.active ? { 'X-CSRF-Token': account.csrf } : {}),
              },
              body: JSON.stringify(request),
              signal,
            });
            if (!response.ok)
              throw new Error(
                response.status === 409 ? '档案版本变化，请完成同步' : '入境路径服务暂不可用',
              );
            const result = parseEligibilityResponse((await response.json()) as unknown);
            if (!result) throw new Error('入境路径响应校验失败');
            if (result.publicationId !== input.publicationId) continue; // Publishing concurrently must never mix catalog and results.
            if (!controller.signal.aborted) {
              setRemote({ key: queryKey, response: result, bundle });
              setConnection('服务端校验');
            }
            return;
          }
          throw new Error('政策版本正在切换');
        } catch (error: unknown) {
          if (!controller.signal.aborted)
            setConnection(
              (signal.aborted
                ? '政策服务连接超时'
                : error instanceof Error
                  ? error.message
                  : '服务连接失败') + '，当前显示本地政策快照',
            );
        } finally {
          if (!controller.signal.aborted) setPending(false);
        }
      })();
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [queryKey, retryVersion]);
  return {
    archive,
    response: remote?.key === queryKey ? remote.response : local,
    bundle: remote?.key === queryKey ? remote.bundle : seed!,
    label: pending ? connection : remote?.key === queryKey ? '服务端校验' : connection,
    pending,
    retry: () => setRetryVersion((version) => version + 1),
    online: remote?.key === queryKey,
  };
}
