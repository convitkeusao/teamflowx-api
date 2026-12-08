import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BoardsModule } from '../boards/boards.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { BoardTasksController } from './board-tasks.controller.js';
import { ChecklistItemsController } from './checklists/checklist-items.controller.js';
import { TaskCommentsController } from './comments/task-comments.controller.js';
import { TasksController } from './tasks.controller.js';
import { TaskCommentsModule } from './comments/task-comments.module.js';
import { TaskChecklistsModule } from './checklists/task-checklists.module.js';
import { TaskDashboardModule } from './dashboard/task-dashboard.module.js';
import { TasksService } from './tasks.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';

@Module({
  imports: [
    AuthModule,
    BoardsModule,
    PrismaModule,
    RealtimeModule,
    TaskCommentsModule,
    TaskChecklistsModule,
    TaskDashboardModule,
  ],
  controllers: [
    BoardTasksController,
    TasksController,
    ChecklistItemsController,
    TaskCommentsController,
  ],
  providers: [TasksService],
})
export class TasksModule {}
