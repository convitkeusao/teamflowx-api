import { IsOptional, IsUUID } from 'class-validator';

export class CreateColumnDividerDto {
  @IsOptional()
  @IsUUID('4', { message: 'Task ID phải là UUID hợp lệ.' })
  afterTaskId?: string | null;
}
