import { ArrayUnique, IsArray, IsUUID } from 'class-validator';
export class ReorderColumnsDto {
  @IsArray()
  @ArrayUnique({ message: 'Danh sách column không được chứa ID trùng lặp.' })
  @IsUUID('4', {
    each: true,
    message: 'Mỗi column ID phải là UUID hợp lệ.',
  })
  columnIds: string[];
}
