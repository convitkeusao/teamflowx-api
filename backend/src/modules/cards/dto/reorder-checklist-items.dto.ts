import { ArrayUnique, IsArray, IsUUID } from 'class-validator';
export class ReorderChecklistItemsDto {
  @IsArray()
  @ArrayUnique({
    message: 'Danh sách checklist không được chứa ID trùng lặp.',
  })
  @IsUUID('4', { each: true })
  itemIds: string[];
}
