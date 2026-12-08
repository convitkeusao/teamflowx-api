import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module.js';
import { BoardsModule } from '../../boards/boards.module.js';
import { RealtimeModule } from '../../realtime/realtime.module.js';
import { TaskChecklistsService } from './task-checklists.service.js';

@Module({ imports: [PrismaModule, BoardsModule, RealtimeModule], providers: [TaskChecklistsService], exports: [TaskChecklistsService] })
export class TaskChecklistsModule {}
