import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BoardsModule } from '../boards/boards.module.js';
import { CryptoModule } from '../../common/crypto/crypto.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectMembersService } from './project-members.service.js';
import { ProjectsService } from './projects.service.js';
import { ProjectGitHubService } from './project-github.service.js';
import { ProjectGitHubController } from './project-github.controller.js';

@Module({
  imports: [AuthModule, BoardsModule, CryptoModule, PrismaModule],
  controllers: [ProjectsController, ProjectGitHubController],
  providers: [ProjectsService, ProjectMembersService, ProjectGitHubService],
})
export class ProjectsModule {}
