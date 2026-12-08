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

export type BoardReply =
  | { success: true; boardId: string }
  | { success: false; message?: string };
