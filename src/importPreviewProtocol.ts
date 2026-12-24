import type { AppData } from './domain';
import type { ImportMode, ImportPlan } from './archiveImport';
export interface ImportPreviewRequest {
  current: AppData;
  incoming: AppData;
  mode: ImportMode;
}
export type ImportPreviewResponse = { plan: ImportPlan; error: '' } | { plan: null; error: string };
