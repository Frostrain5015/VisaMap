import type { ArchiveV2, TravelDocument, Authorization, Traveler } from '../model/v2';
export type CheckState = 'pass' | 'fail' | 'unknown' | 'not_applicable';
export type PathState =
  'eligible' | 'conditionally_available' | 'required_action' | 'not_applicable' | 'unknown';
export type Rule =
  | { op: 'document.applicable'; destinations: string[] | null }
  | { op: 'all' | 'any'; rules: Rule[] }
  | { op: 'not'; rule: Rule }
  | {
      op: 'document.valid';
      months?: number;
      days?: number;
      from?: 'entry' | 'exit';
      exclusive?: boolean;
    }
  | { op: 'document.issued'; years: number }
  | { op: 'document.authorization-buffer'; months: number }
  | { op: 'purpose.in'; values: string[] }
  | { op: 'policy.window'; from: string | null; until: string | null; basis: 'entry' | 'full-trip' }
  | { op: 'age.minimum'; years: number }
  | { op: 'fact.confirmed'; code: string; message: string }
  | { op: 'stay.limit'; days?: number; months?: number; singleDays?: number; useGranted?: boolean }
  | {
      op: 'stay.quota';
      setId: string;
      maxDays: number;
      window:
        | { kind: 'rolling'; days: number }
        | { kind: 'rolling-months'; months: number }
        | { kind: 'calendar-year' }
        | { kind: 'anchored'; months: number };
    }
  | {
      op: 'authorization.valid';
      basis: 'entry' | 'full-trip';
      issuerChoices?: string[];
      initialEntryMonths?: number;
      issuedValidityMonthsMustExceed?: number;
      minRemainingMonths?: number;
      qualifierCode?: string;
      qualifierMessage?: string;
      requirePurpose: boolean;
      scopeRequired?: boolean;
    }
  | {
      op: 'authorization.entries';
      multiple: boolean;
      ignoreExhaustion?: boolean;
      allowances?: ('single' | 'multiple')[];
    };
export interface RouteDefinition {
  id: string;
  destinationId: string;
  documentTypeId: string;
  nationalityIds: string[];
  purposeIds: string[];
  kind:
    | 'visa_free'
    | 'held_authorization'
    | 'third_country'
    | 'arrival'
    | 'advance_application'
    | 'domestic';
  mapStatus: string;
  authorizationTypeIds: string[];
  expression: Rule;
  sourceIds: string[];
  coverage: 'reviewed' | 'partial' | 'conflict' | 'uncovered';
  notes: { text: string; target: 'document' | 'authorization' | 'path' }[];
  credentialRequirement?: {
    name: string;
    description: string;
    flagCode?: string;
    applicationMethod?: string;
  };
}
export interface CatalogDocumentType {
  id: string;
  issuerId: string;
  name: string;
  family: string;
  applicableDestinationIds: string[] | null;
}
export interface CatalogAuthorizationType {
  id: string;
  destination: string;
  issuer: string;
  label: string;
  definition: Record<string, unknown>;
}
export interface DiscoverySeed {
  id: string;
  destinationId: string;
  documentTypeIds: string[];
  category: 'popular' | 'scenic';
  weight: number;
  description: string;
  sourceTitle: string;
  sourceUrl: string;
  reviewedOn: string;
}
export interface PolicyBundle {
  schemaVersion: 1;
  engineVersion: '2.0';
  documentTypes: CatalogDocumentType[];
  authorizationTypes: CatalogAuthorizationType[];
  destinations: {
    id: string;
    name: string;
    english: string;
    flagCode: string;
    parentId: string | null;
  }[];
  territorySets: { id: string; members: string[] }[];
  sources: { id: string; title: string; url: string; kind: string }[];
  discovery?: DiscoverySeed[];
  routes: RouteDefinition[];
}
export interface ConditionResult {
  code: string;
  state: CheckState;
  message: string;
  target: { kind: 'document' | 'authorization' | 'path'; id: string };
  sourceIds: string[];
  input?:
    | { kind: 'confirmation'; code: string }
    | { kind: 'history'; setId: string; from: string; until: string }
    | { kind: 'date'; field: string };
}
export interface EvaluatedPath {
  id: string;
  destinationId: string;
  purposeId?: string;
  routeId: string;
  documentId: string;
  authorizationId: string | null;
  requiredAuthorizationTypeIds: string[];
  kind: RouteDefinition['kind'];
  state: PathState;
  mapStatus: string;
  enabled: boolean;
  conditions: ConditionResult[];
  notes: RouteDefinition['notes'];
  credentialRequirement?: RouteDefinition['credentialRequirement'];
  coverage: RouteDefinition['coverage'];
  sourceIds: string[];
}
export interface EngineContext {
  archive: ArchiveV2;
  traveler: Traveler;
  document: TravelDocument;
  authorization: Authorization | null;
  route: RouteDefinition;
  purposeId: string;
  entryOn: string;
  exitOn: string;
  territorySets: ReadonlyMap<string, readonly string[]>;
  /** Other stops of the same planned trip, used for set-wide quotas (e.g. Schengen 90/180). */
  tripSegments?: readonly { jurisdictionId: string; entryOn: string; exitOn: string }[];
}
export interface EligibilityV2Response {
  publicationId: string;
  engineVersion: '2.0';
  evaluatedAt: string;
  results: { destinationId: string; paths: EvaluatedPath[]; suggestedPathId: string | null }[];
}
