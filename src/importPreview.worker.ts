import { planArchiveImport } from './archiveImport';
import type { ImportPreviewRequest, ImportPreviewResponse } from './importPreviewProtocol';
self.addEventListener('message', (event: MessageEvent<ImportPreviewRequest>) => {
  const { current, incoming, mode } = event.data;
  let response: ImportPreviewResponse;
  try {
    response = { plan: planArchiveImport(current, incoming, mode), error: '' };
  } catch (error: unknown) {
    response = { plan: null, error: error instanceof Error ? error.message : '无法合并备份' };
  }
  self.postMessage(response);
});
