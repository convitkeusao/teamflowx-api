export interface RealtimeActor {
  id: string;
  fullName: string | null;
  avatarUrl: string | null;
}

export interface RealtimeSocketData {
  userId: string;
  sessionId: string;
  expiresAt: number;
  boardIds: Set<string>;
}
