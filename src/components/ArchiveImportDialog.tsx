import { useState } from 'react';
import type { AppData } from '../domain';
import type { ImportMode } from '../archiveImport';
import { useImportPreview } from '../useImportPreview';
import { ContentTransition, Reveal } from './ContentMotion';
import { LoadingState } from './Motion';
import { Dialog } from './Dialogs';

interface ArchiveImportDialogProps {
  current: AppData;
  incoming: AppData;
  filename: string;
  targetLabel: string;
  recovery: boolean;
  disabled: boolean;
  onConfirm: (data: AppData, mode: ImportMode) => void;
  onClose: () => void;
}

export default function ArchiveImportDialog(props: ArchiveImportDialogProps) {
  const [mode, setMode] = useState<ImportMode>(props.recovery ? 'replace' : 'merge');
  const preview = useImportPreview({ current: props.current, incoming: props.incoming, mode });
  const [presented, setPresented] = useState('');
  const previewKey = `${mode}:${preview.pending ? 'pending' : preview.error ? 'error' : 'ready'}`;
  return (
    <Dialog title="预览备份导入" onClose={props.onClose}>
      <div className="confirmation-body archive-import-preview">
        <p>文件：{props.filename}</p>
        <p>
          目标：<strong>{props.targetLabel}</strong>
        </p>
        <fieldset className="import-mode-options">
          <legend>导入方式</legend>
          <label>
            <input
              type="radio"
              name="import-mode"
              value="merge"
              checked={mode === 'merge'}
              disabled={props.recovery}
              onChange={() => setMode('merge')}
            />
            合并记录，保留当前查询与提醒设置
          </label>
          <label>
            <input
              type="radio"
              name="import-mode"
              value="replace"
              checked={mode === 'replace'}
              onChange={() => setMode('replace')}
            />
            替换全部记录和设置
          </label>
        </fieldset>
        <ContentTransition identity={previewKey} onCommit={setPresented}>
          {preview.pending && <LoadingState label="正在计算备份预览…" compact />}
          {preview.plan && (
            <div className="import-record-summary" aria-live="polite">
              <p>
                导入后：{preview.plan.data.passports.length}张旅行证件、
                {preview.plan.data.visas.length}条签证 / 授权记录。
              </p>
              {mode === 'merge' ? (
                <p>
                  新增{preview.plan.addedDocuments}张证件、{preview.plan.addedAuthorizations}
                  条授权；相同记录跳过，冲突记录保留为独立副本。
                </p>
              ) : (
                <p>
                  {props.recovery
                    ? '原始本地内容会先保留为恢复副本。'
                    : '确认前会导出当前档案备份，随后替换记录。'}
                </p>
              )}
              <Reveal show={preview.plan.copiedConflicts > 0}>
                <p>{preview.plan.copiedConflicts}项标识冲突已分配新编号，签证仍绑定各自证件。</p>
              </Reveal>
            </div>
          )}
          {preview.error && (
            <div role="alert">
              <p className="inline-error">{preview.error}</p>
              <button className="button secondary" onClick={preview.retry}>
                重试预览
              </button>
            </div>
          )}
        </ContentTransition>
        <div className="form-footer">
          <button className="button secondary" onClick={props.onClose}>
            取消
          </button>
          <button
            className="button primary"
            disabled={!preview.plan || presented !== previewKey || props.disabled}
            onClick={() => {
              if (preview.plan) props.onConfirm(preview.plan.data, mode);
            }}
          >
            确认导入
          </button>
        </div>
      </div>
    </Dialog>
  );
}
