import { IsNotEmpty, IsString, Matches } from 'class-validator';

export class AcceptProjectInvitationDto {
  @IsString()
  @IsNotEmpty({ message: 'Token lời mời không được để trống.' })
  @Matches(/^[A-Za-z0-9_-]{43}$/, {
    message: 'Token lời mời không hợp lệ.',
  })
  token: string;
}
