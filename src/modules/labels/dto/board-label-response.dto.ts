export class BoardLabelResponseDto {
  id: string;

  boardId: string;

  name: string;

  color: string;

  createdAt: Date;

  updatedAt: Date;
}
export class BoardLabelDeleteResponseDto {
  message: string;
}
