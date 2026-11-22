import type { Locale } from '@plano/common';

export interface AuthUser {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  locale: Locale;
  /** Null without a profile picture; versions the avatar URL otherwise. */
  avatarVersion: number | null;
}

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous';
