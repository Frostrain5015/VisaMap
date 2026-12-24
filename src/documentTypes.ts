import type { Passport } from './domain';

interface TravelDocumentType {
  type: Passport['type'];
  issuer: string;
  name: string;
}

export const TRAVEL_DOCUMENT_TYPES: readonly TravelDocumentType[] = [
  { type: 'ordinary', issuer: 'CN', name: '中国护照' },
  { type: 'hkmo', issuer: 'CN', name: '港澳通行证' },
  { type: 'hksar', issuer: 'HK', name: '香港特区护照' },
];
