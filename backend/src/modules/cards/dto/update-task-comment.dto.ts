import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
export class UpdateTaskCommentDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Nội dung bình luận không được để trống.' })
  @MaxLength(5000, {
    message: 'Nội dung bình luận không được vượt quá 5000 ký tự.',
  })
  content: string;
}
