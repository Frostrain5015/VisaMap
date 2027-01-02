/** 中国大陆居民出入境证件类型定义表（护照、港澳通行证等） */
import type { Passport } from './domain';

interface TravelDocumentType {
  type: Passport['type'];
  issuer: string;
  name: string;
}

export const TRAVEL_DOCUMENT_TYPES: readonly TravelDocumentType[] = [
  { type: 'ordinary', issuer: 'CN', name: '中国普通护照' },
  { type: 'hkmo', issuer: 'CN', name: '港澳通行证' },
];
