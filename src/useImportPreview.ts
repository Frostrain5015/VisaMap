import { useEffect, useState } from 'react';
import type { ImportPreviewRequest, ImportPreviewResponse } from './importPreviewProtocol';
interface PreviewResult extends ImportPreviewRequest {
  response: ImportPreviewResponse;
}
export function useImportPreview({ current, incoming, mode }: ImportPreviewRequest) {
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let worker: Worker | undefined;
    let cancelled = false;
    const finish = (response: ImportPreviewResponse) => {
      if (!cancelled) setResult({ current, incoming, mode, response });
      worker?.terminate();
      window.clearTimeout(timeout);
    };
    const timeout = window.setTimeout(
      () => finish({ plan: null, error: '备份预览计算超时，请重试。' }),
      15000,
    );
    try {
      worker = new Worker(new URL('./importPreview.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (event: MessageEvent<ImportPreviewResponse>) => finish(event.data);
      worker.onerror = (event) => {
        event.preventDefault();
        finish({ plan: null, error: '无法计算备份预览，请重试。' });
      };
      worker.onmessageerror = () => finish({ plan: null, error: '备份预览传输失败，请重试。' });
      worker.postMessage({ current, incoming, mode } satisfies ImportPreviewRequest);
    } catch {
      finish({ plan: null, error: '无法启动备份预览，请重试。' });
    }
    return () => {
      cancelled = true;
      worker?.terminate();
      window.clearTimeout(timeout);
    };
  }, [current, incoming, mode, retry]);
  const response =
    result?.current === current && result.incoming === incoming && result.mode === mode
      ? result.response
      : null;
  return {
    plan: response?.plan ?? null,
    error: response?.error ?? '',
    pending: !response,
    retry: () => {
      setResult(null);
      setRetry((value) => value + 1);
    },
  };
}
