import { ArrayUnique, IsArray, IsUUID } from 'class-validator';
export class SetTaskLabelsDto {
  @IsArray()
  @ArrayUnique({ message: 'Danh sách label không được chứa ID trùng lặp.' })
  @IsUUID('4', { each: true })
  labelIds: string[];
}
