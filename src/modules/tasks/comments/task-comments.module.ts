import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module.js';
import { BoardsModule } from '../../boards/boards.module.js';
import { RealtimeModule } from '../../realtime/realtime.module.js';
import { TaskCommentsService } from './task-comments.service.js';

@Module({ imports: [PrismaModule, BoardsModule, RealtimeModule], providers: [TaskCommentsService], exports: [TaskCommentsService] })
export class TaskCommentsModule {}
