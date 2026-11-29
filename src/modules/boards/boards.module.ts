import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import {
  BoardsController,
  ProjectBoardsController,
} from './boards.controller.js';
import { BoardsService } from './boards.service.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [ProjectBoardsController, BoardsController],
  providers: [BoardsService],
  exports: [BoardsService],
})
export class BoardsModule {}
