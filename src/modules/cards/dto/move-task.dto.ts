import { IsInt, IsUUID, Min } from 'class-validator';
export class MoveTaskDto {
  @IsUUID('4')
  destinationColumnId: string;
  @IsInt()
  @Min(0)
  position: number;
}
