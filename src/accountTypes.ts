import type { AppData } from './domain';

export interface AccountUser {
  id: string;
  displayName: string;
  email?: string;
}
export type AccountSession =
  | { authenticated: false; configured: boolean }
  | { authenticated: true; configured: true; user: AccountUser; csrfToken: string };
export interface AccountArchive {
  data: AppData | null;
  revision: number;
}
