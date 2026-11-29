import { IsArray, IsUUID } from 'class-validator';

export class SetMemberTagsDto {
  @IsArray()
  @IsUUID('4', { each: true })
  tags: string[];
}
