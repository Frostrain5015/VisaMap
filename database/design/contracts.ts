/** Design-only contracts; generate final API types from runtime schemas.
 * These are not a running API or a second implementation of policy logic. */
export type CheckState = 'pass' | 'fail' | 'unknown' | 'not_applicable';
export type PathState =
  'eligible' | 'conditionally_available' | 'required_action' | 'not_applicable' | 'unknown';
export type DateOnly = string; // Runtime schema must validate ISO date and calendar validity.

export interface DocumentTypeDto {
  id: string;
  authorityId: string;
  family: 'passport' | 'travel_permit' | 'travel_document';
  displayName: string;
  flagAssetKey: string | null;
  supported: boolean;
  catalogRevision: number;
}
export interface TravelDocumentDto {
  id: string;
  travelerId: string;
  documentTypeId: string;
  nationalityId: string | null;
  label: string;
  issuedOn: DateOnly | null;
  validFrom: DateOnly | null;
  validUntil: DateOnly;
  state: 'active' | 'archived' | 'revoked' | 'unverified';
  rowVersion: number;
}
export interface AuthorizationDto {
  id: string;
  travelerId: string;
  boundDocumentId: string;
  typeId: string;
  issuedOn: DateOnly | null;
  validFrom: DateOnly | null;
  validUntil: DateOnly;
  entryDeadlineOn: DateOnly | null;
  firstEnteredOn: DateOnly | null;
  entryAllowance: 'single' | 'multiple';
  perEntryStay: { value: number; unit: 'day' | 'calendar_month' } | null;
  purposeIds: string[];
  scope: { mode: 'type_default' } | { mode: 'explicit'; jurisdictionIds: string[] };
  state: 'active' | 'archived' | 'revoked' | 'unverified' | 'demo';
  rowVersion: number;
}
export interface TripContextDto {
  destinationIds: string[];
  purposeId: string;
  entryOn: DateOnly;
  exitOn: DateOnly;
  portId?: string;
  departureJurisdictionId?: string;
  facts?: Record<string, boolean | string | number | null>;
}
export type EligibilityRequest =
  | {
      mode: 'account';
      documentId: string;
      includeBoundAuthorizations: boolean;
      trip: TripContextDto;
    }
  | {
      mode: 'ephemeral';
      document: TravelDocumentDto;
      authorizations: AuthorizationDto[];
      traveler: { nationalityIds: string[]; birthOn: DateOnly | null };
      includeBoundAuthorizations: boolean;
      trip: TripContextDto;
      // Explicit completeness is required for quota checks, never infer zero usage.
      history: {
        completeDuring: { territorySetId: string; from: DateOnly; until: DateOnly }[];
        stays: { jurisdictionId: string; entryOn: DateOnly; exitOn: DateOnly | null }[];
      };
    };
export interface EntryPathDto {
  id: string;
  policyRouteId: string;
  kind:
    | 'visa_free'
    | 'held_authorization'
    | 'third_country'
    | 'arrival'
    | 'advance_application'
    | 'domestic';
  state: PathState;
  components: (
    | { kind: 'travel_document'; documentId: string }
    | { kind: 'authorization'; authorizationId: string; boundDocumentId: string }
    | { kind: 'required_authorization'; typeId: string }
  )[];
  checks: {
    code: string;
    state: CheckState;
    target:
      | { kind: 'path' }
      | { kind: 'travel_document'; id: string }
      | { kind: 'authorization'; id: string };
    messageKey: string;
    parameters: Record<string, boolean | string | number | null>;
    sourceAssertionIds: string[];
  }[];
  stayLimit: {
    value: number;
    unit: 'day' | 'calendar_month';
    basis: 'per_entry' | 'remaining_quota';
  } | null;
}
export interface DestinationEligibilityDto {
  destinationId: string;
  paths: EntryPathDto[];
  // Best path is only a presentation hint, never the sole available path.
  suggestedPathId: string | null;
  coverage: 'reviewed' | 'partial' | 'conflict' | 'uncovered';
}
export interface EligibilityResponse {
  publicationId: string;
  engineVersion: string;
  evaluatedAt: string;
  results: DestinationEligibilityDto[];
}
