export type OAuthProvider = 'github' | 'google';

export interface OAuthProfile {
  provider: OAuthProvider;
  providerAccountId: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  username: string | null;
}

export interface OAuthLinkSession {
  id: string;
  sid: string;
  expiresAt: number;
}
