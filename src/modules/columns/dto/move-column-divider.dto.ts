import { IsUUID, ValidateIf } from 'class-validator';

export class MoveColumnDividerDto {
  @IsUUID('4')
  destinationColumnId: string;

  @ValidateIf((_object, value) => value !== null)
  @IsUUID('4')
  afterTaskId: string | null;
}
