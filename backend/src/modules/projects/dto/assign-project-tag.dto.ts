import { IsUUID } from 'class-validator';
export class AssignProjectTagDto {
  @IsUUID(undefined, { message: 'Tag không hợp lệ.' })
  tagId: string;
}
