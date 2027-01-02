import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEntryView, cleanText } from '../src/entryView';
import type { EvaluatedPath } from '../src/engine/contracts';

function samplePath(overrides: Partial<EvaluatedPath> = {}): EvaluatedPath {
  return {
    id: 'ordinary:MY:base:passport-cn:document',
    destinationId: 'MY',
    routeId: 'ordinary:MY:base',
    documentId: 'passport-cn',
    authorizationId: null,
    requiredAuthorizationTypeIds: [],
    kind: 'visa_free',
    state: 'eligible',
    mapStatus: 'free',
    enabled: true,
    coverage: 'reviewed',
    sourceIds: ['src-my'],
    notes: [
      { text: '180天内累计停留不超过90天，需核对既往记录。', target: 'document' },
      { text: '提交 MDAC 入境申报。', target: 'path' },
    ],
    conditions: [
      {
        code: 'document.applicable',
        state: 'pass',
        message: '该旅行证件须适用于当前目的地。',
        target: { kind: 'document', id: 'passport-cn' },
        sourceIds: ['src-my'],
      },
      {
        code: 'document.valid',
        state: 'pass',
        message: '旅行证件须至少有效至2027-01-08。',
        target: { kind: 'document', id: 'passport-cn' },
        sourceIds: ['src-my'],
      },
      {
        code: 'document.valid',
        state: 'pass',
        message: '旅行证件须至少有效至2027-07-02。',
        target: { kind: 'document', id: 'passport-cn' },
        sourceIds: ['src-my'],
      },
      {
        code: 'stay.quota',
        state: 'pass',
        message: '按已录入旅行历史及本次行程计算，累计停留不得超过90天。',
        target: { kind: 'path', id: 'ordinary:MY:base' },
        sourceIds: ['src-my'],
      },
      {
        code: 'policy.window',
        state: 'pass',
        message: '旅行须处于该条政策已确认的生效期限内。',
        target: { kind: 'path', id: 'ordinary:MY:base' },
        sourceIds: ['src-my'],
      },
      {
        code: 'stay.limit',
        state: 'pass',
        message: '本次入境最多允许停留30天。',
        target: { kind: 'path', id: 'ordinary:MY:base' },
        sourceIds: ['src-my'],
      },
    ],
    ...overrides,
  };
}

test('pass-silent hides satisfied passport validity, internal checks, and deduplicates quota notes', () => {
  const view = buildEntryView(
    samplePath(),
    'free',
    [
      {
        id: 'src-my',
        title: '马来西亚移民局 · 中国公民免签 FAQ',
        url: 'https://example.com',
        kind: 'official',
      },
    ],
    {
      setId: 'MY',
      usedDays: 7,
      maxDays: 90,
      windowKind: 'rolling',
      windowValue: 180,
      hasPrior: false,
    },
  );
  assert.equal(view.stayLimit, '最多停留 30 天');
  assert.equal(view.quotaNotice, null);
  assert.deepEqual(view.blockers, []);
  assert.deepEqual(view.preparations, ['提交 MDAC 入境申报']);
  assert.deepEqual(view.details, ['180 天内累计不超过 90 天']);
  assert.equal(view.sources[0].title, '马来西亚移民局 中国公民免签 FAQ');
  assert.ok(!view.sources[0].title.includes('·'));
});

test('shows dynamic quota warning only when prior history brings total near limit', () => {
  const view = buildEntryView(samplePath(), 'free', [], {
    setId: 'MY',
    usedDays: 76,
    maxDays: 90,
    windowKind: 'rolling',
    windowValue: 180,
    hasPrior: true,
  });
  assert.equal(view.quotaNotice, '180 天内将累计停留 76 天（上限 90 天）');
  assert.deepEqual(view.details, []);
});

test('merges duplicate failing document.valid checks to strictest date', () => {
  const path = samplePath({
    state: 'not_applicable',
    conditions: [
      {
        code: 'document.valid',
        state: 'fail',
        message: '旅行证件须至少有效至2027-01-08。',
        target: { kind: 'document', id: 'passport-cn' },
        sourceIds: [],
      },
      {
        code: 'document.valid',
        state: 'fail',
        message: '旅行证件须至少有效至2027-07-02。',
        target: { kind: 'document', id: 'passport-cn' },
        sourceIds: [],
      },
    ],
  });
  const view = buildEntryView(path, 'fail', []);
  assert.deepEqual(view.blockers, ['护照需有效至 2027 年 7 月 2 日']);
});

test('cleanText removes middle dots and trailing periods', () => {
  assert.equal(cleanText('新加坡 ICA · 入境条件。'), '新加坡 ICA 入境条件');
});
