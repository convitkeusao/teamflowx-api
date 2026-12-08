import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ListMyTasksDto } from '../dashboard/dto/list-my-tasks.dto.js';

export class ListArchivedTasksDto extends ListMyTasksDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;
}
