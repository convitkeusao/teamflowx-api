import { Body, Controller, Post } from '@nestjs/common';
import { IsString, Length, Matches } from 'class-validator';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { ProjectGitHubService } from './project-github.service.js';

class ExchangeGitHubDto {
  @IsString()
  @Length(1, 512)
  code: string;

  @IsString()
  @Length(1, 4096)
  @Matches(/^[A-Za-z0-9_-]+$/)
  state: string;
}

class GitHubTicketDto {
  @IsString()
  @Length(1, 4096)
  @Matches(/^[A-Za-z0-9_-]+$/)
  ticket: string;
}

@Controller('projects/github/setup')
export class ProjectGitHubController {
  constructor(private readonly github: ProjectGitHubService) {}

  @Post('start')
  start(@CurrentUser() user: AuthenticatedUser) {
    return this.github.start(user.id);
  }

  @Post('exchange')
  exchange(@CurrentUser() user: AuthenticatedUser, @Body() dto: ExchangeGitHubDto) {
    return this.github.exchange(user.id, dto.state, dto.code);
  }

  @Post('repositories')
  repositories(@CurrentUser() user: AuthenticatedUser, @Body() dto: GitHubTicketDto) {
    return this.github.repositories(user.id, dto.ticket);
  }
}
