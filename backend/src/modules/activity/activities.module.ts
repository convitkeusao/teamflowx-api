import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ActivityInterceptor } from '../../common/interceptors/activity-log.interceptor.js';
import { AuthModule } from '../auth/auth.module.js';
import { BoardsModule } from '../boards/boards.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import {
  BoardActivitiesController,
  ProjectActivitiesController,
  TaskActivitiesController,
} from './activities.controller.js';
import { ActivityService } from './activity.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';

@Module({
  imports: [AuthModule, BoardsModule, PrismaModule, RealtimeModule],
  controllers: [
    BoardActivitiesController,
    ProjectActivitiesController,
    TaskActivitiesController,
  ],
  providers: [
    ActivityService,
    { provide: APP_INTERCEPTOR, useClass: ActivityInterceptor },
  ],
  exports: [ActivityService],
})
export class ActivitiesModule {}
