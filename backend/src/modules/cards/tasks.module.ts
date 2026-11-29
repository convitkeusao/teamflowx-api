import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BoardsModule } from '../boards/boards.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import {
  BoardTasksController,
  ChecklistItemsController,
  TasksController,
} from './tasks.controller.js';
import { TaskChecklistsModule } from '../checklists/task-checklists.module.js';
import { TaskDashboardModule } from '../dashboard/task-dashboard.module.js';
import { TasksService } from './tasks.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';

@Module({
  imports: [AuthModule, BoardsModule, PrismaModule, RealtimeModule, TaskChecklistsModule, TaskDashboardModule],
  controllers: [
    BoardTasksController,
    TasksController,
    ChecklistItemsController,
  ],
  providers: [TasksService],
})
export class TasksModule {}
