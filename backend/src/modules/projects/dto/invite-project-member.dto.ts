import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, Matches, MaxLength, ValidateIf } from 'class-validator';

export type GitHubRepositoryPermission = 'pull' | 'push';

export class InviteProjectMemberDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Email không hợp lệ.' })
  @IsNotEmpty({ message: 'Email không được để trống.' })
  @MaxLength(254, { message: 'Email không được vượt quá 254 ký tự.' })
  email: string;

  @ValidateIf((dto: InviteProjectMemberDto) => dto.githubUsername !== undefined || dto.githubPermission !== undefined)
  @Matches(/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i, { message: 'Nhập username GitHub hợp lệ.' })
  githubUsername?: string;

  @ValidateIf((dto: InviteProjectMemberDto) => dto.githubUsername !== undefined || dto.githubPermission !== undefined)
  @IsIn(['pull', 'push'])
  githubPermission?: GitHubRepositoryPermission;
}
