import { useState } from 'react';
import { Dialog } from './Dialogs';
import type { ArchiveV2 } from '../model/v2';
import { dateOnly } from '../model/v2';
import type { ConditionResult, EvaluatedPath } from '../engine/contracts';
export default function ConditionEditor({
  condition,
  path,
  archive,
  tripDates,
  onChange,
  onClose,
}: {
  condition: ConditionResult;
  path: EvaluatedPath;
  archive: ArchiveV2;
  tripDates?: { entryOn: string; exitOn: string };
  onChange: (archive: ArchiveV2) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(''),
    [error, setError] = useState('');
  const document = archive.documents.find((d) => d.id === path.documentId)!;
  const trip = tripDates ?? archive.preferences.trip;
  const confirm = (answer: boolean) => {
    const input = condition.input;
    if (input?.kind !== 'confirmation') return;
    onChange({
      ...archive,
      facts: [
        ...archive.facts.filter(
          (f) =>
            !(
              f.code === input.code &&
              (f.routeId ?? null) === (path.routeId ?? null) &&
              f.documentId === document.id &&
              (f.authorizationId ?? null) === (path.authorizationId ?? null) &&
              f.entryOn === trip.entryOn &&
              f.exitOn === trip.exitOn
            ),
        ),
        {
          id: crypto.randomUUID(),
          code: input.code,
          travelerId: document.travelerId,
          documentId: document.id,
          authorizationId: path.authorizationId,
          routeId: path.routeId,
          entryOn: trip.entryOn,
          exitOn: trip.exitOn,
          value: answer,
        },
      ],
    });
    onClose();
  };
  return (
    <Dialog title="确认入境条件" onClose={onClose}>
      <div className="confirmation-body condition-editor">
        <p>{condition.message}</p>
        {condition.input?.kind === 'confirmation' && (
          <div className="form-footer">
            <button className="button secondary" onClick={() => confirm(false)}>
              不满足
            </button>
            <button className="button primary" onClick={() => confirm(true)}>
              确认满足
            </button>
          </div>
        )}
        {condition.input?.kind === 'date' && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const input = condition.input;
              if (input?.kind !== 'date' || !dateOnly(value) || value > trip.entryOn) {
                setError('请选择不晚于本次入境日的首次入境日期。');
                return;
              }
              onChange({
                ...archive,
                facts: [
                  ...archive.facts.filter(
                    (f) => !(f.code === input.field && f.travelerId === document.travelerId),
                  ),
                  {
                    id: crypto.randomUUID(),
                    code: input.field,
                    travelerId: document.travelerId,
                    documentId: null,
                    authorizationId: null,
                    routeId: null,
                    entryOn: null,
                    exitOn: null,
                    value,
                  },
                ],
              });
              onClose();
            }}
          >
            <label className="standalone-label">
              此累计周期首次入境日
              <input
                type="date"
                aria-label="累计周期首次入境日"
                value={value}
                max={trip.entryOn}
                required
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            {error && <p className="inline-error">{error}</p>}
            <div className="form-footer">
              <button className="button primary" type="submit">
                保存并校验
              </button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
