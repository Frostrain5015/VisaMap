import test from 'node:test';
import assert from 'node:assert/strict';
import { getEligibility, parseAppData, seedData } from '../src/domain';
import type { Destination, Visa } from '../src/domain';
import {
  findVisaType,
  resolveVisaType,
  VISA_TYPES,
  visaTypesFor,
  visaTypeName,
} from '../src/visaTypes';

const data = seedData('2026-10-03');
const destination: Destination = {
  code: 'US',
  name: '美国',
  english: 'United States',
  region: '北美洲',
  center: [-100, 40],
  zoom: 3,
  base: 'required',
  stay: null,
  description: '',
};
test('catalog entries have unique IDs, official sources and country-bound types', () => {
  assert.equal(new Set(VISA_TYPES.map((type) => type.id)).size, VISA_TYPES.length);
  for (const type of VISA_TYPES) {
    assert.ok(type.purposes.length);
    assert.match(
      type.source,
      /^https:\/\/(www.nyidanmark.dk|technology.gov.kn|www.gov.uk|www.canada.ca|www.immigration.govt.nz|israel-entry.piba.gov.il|immi.homeaffairs.gov.au|www.etakenya.go.ke|www\.cbp\.gov|evisa\.gov\.mz|eta\.dha\.gov\.za|aip\.scaa\.gov\.so|www\.ics\.gov\.sc|eta.gov.lk|g-cnmi-eta.cbp.dhs.gov|snedai.com|www.k-eta.go.kr|travel.state.gov|www.mofa.go.jp|www.moj.go.jp|overseas.mofa.go.kr|evisa.gov.vn|www.nia.gov.cn|www.immigration.gov.tw|home-affairs.ec.europa.eu|bontang.imigrasi.go.id|cn.nepalembassy.gov.np|www.evisa.gov.kh|www.laoevisa.gov.la|luangprabang.china-consulate.gov.cn|customs.gov.tl|visa.visitsaudi.com|beijing.mofa.gov.bd|file.mofa.gov.bd|cs.mfa.gov.cn|evisa.gov.ph|immigration.gov.ph|evisatraveller.mfa.ir|www.general-security.gov.lb|matsne.gov.ge|www.evisa.e-gov.kg|consular.tj|gdrfad.gov.ae|evisa.rop.gov.om|www.moi.gov.jo|dgip.gov.pk|bhutan.travel|www.doi.gov.bt|immigration.gov.mn|www.immigration.gov.mn)\//,
    );
    assert.ok(visaTypesFor(type.destination).includes(type));
  }
  assert.ok(findVisaType('US:J-1'));
  assert.ok(findVisaType('US:F-1'));
  assert.equal(visaTypeName(findVisaType('US:H-1B')!), '美国H-1B类工作签证');
  assert.equal(visaTypeName(findVisaType('US:B1/B2')!), '美国B1/B2类旅游签证');
  assert.ok(visaTypesFor('KR-49').some((type) => type.id === 'KR:C-3-9'));
});
test('free-form legacy records stay stored but cannot make a visa-required map green', () => {
  const record: Visa = {
    ...data.visas[1],
    typeId: undefined,
    isDemo: false,
    name: '随意自定义签证',
    category: 'UNKNOWN',
  };
  assert.equal(resolveVisaType(record), undefined);
  assert.equal(
    getEligibility(destination, data.passports[0], [record], data.trip, true).status,
    'unknown',
  );
  assert.equal(parseAppData({ ...data, visas: [record] })?.visas[0].name, record.name);
  assert.equal(parseAppData({ ...data, visas: [{ ...record, typeId: 'US:FAKE' }] }), null);
  assert.equal(
    parseAppData({ ...data, visas: [{ ...record, destination: 'JP', typeId: 'US:F-1' }] }),
    null,
  );
});
test('type recognition enforces purpose even if a saved display name or purpose is misleading', () => {
  const record: Visa = {
    ...data.visas[1],
    typeId: 'US:F-1',
    isDemo: false,
    purpose: 'tourism',
    name: '旅游签证',
  };
  assert.notEqual(
    getEligibility(destination, data.passports[0], [record], data.trip, true).status,
    'owned',
  );
  const student = { ...record, purpose: 'study' as const };
  assert.equal(
    getEligibility(
      destination,
      data.passports[0],
      [student],
      { ...data.trip, purpose: 'study' },
      true,
    ).status,
    'owned',
  );
});
