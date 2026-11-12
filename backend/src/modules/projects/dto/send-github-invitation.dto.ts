import { IsString, Length, Matches } from 'class-validator';

export class SendGitHubInvitationDto {
  @IsString()
  @Length(1, 4096)
  @Matches(/^[A-Za-z0-9_-]+$/)
  ticket: string;
}
