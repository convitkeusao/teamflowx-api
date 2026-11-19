export class ColumnResponseDto {
  id: string;

  boardId: string;

  name: string;

  position: number;

  createdAt: Date;

  updatedAt: Date;
}
export class ColumnDeleteResponseDto {
  message: string;

  columns: ColumnResponseDto[];
}
