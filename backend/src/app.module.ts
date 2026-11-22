import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { ServerTimingInterceptor } from './common/interceptors/server-timing.interceptor.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { JobsModule } from './modules/auth/jobs/jobs.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { BoardsModule } from './modules/boards/boards.module.js';
import { ColumnsModule } from './modules/columns/columns.module.js';
import { TasksModule } from './modules/cards/tasks.module.js';
import { LabelsModule } from './modules/labels/labels.module.js';
import { ActivitiesModule } from './modules/activity/activities.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { HealthModule } from './modules/health/health.module.js';
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env', '.env.local'],
    }),

    ScheduleModule.forRoot(),

    PrismaModule,
    HealthModule,
    AuthModule,
    ProjectsModule,
    BoardsModule,
    ColumnsModule,
    TasksModule,
    LabelsModule,
    ActivitiesModule,
    RealtimeModule,
    UsersModule,
    JobsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ServerTimingInterceptor },
    {
      provide: APP_PIPE,
      useFactory: () =>
        new ValidationPipe({
          whitelist: true,
          transform: true,
          forbidNonWhitelisted: true,
          transformOptions: { enableImplicitConversion: false },
        }),
    },
  ],
})
export class AppModule {}
