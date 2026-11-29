export class BoardCreatorResponseDto {
  id: string;

  fullName: string;

  avatarUrl: string | null;
}
export class BoardResponseDto {
  id: string;

  groupId: string;

  name: string;

  description: string | null;

  createdBy: string | null;

  creator: BoardCreatorResponseDto | null;

  createdAt: Date;

  updatedAt: Date;
}
export class BoardDeleteResponseDto {
  message: string;
}
