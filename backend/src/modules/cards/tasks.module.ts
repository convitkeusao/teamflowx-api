import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BoardsModule } from '../boards/boards.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import {
  BoardTasksController,
  TasksController,
} from './tasks.controller.js';
import { TaskDashboardModule } from '../dashboard/task-dashboard.module.js';
import { TasksService } from './tasks.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';

@Module({
  imports: [AuthModule, BoardsModule, PrismaModule, RealtimeModule, TaskDashboardModule],
  controllers: [
    BoardTasksController,
    TasksController,
  ],
  providers: [TasksService],
})
export class TasksModule {}
