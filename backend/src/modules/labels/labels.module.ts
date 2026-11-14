import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BoardsModule } from '../boards/boards.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import {
  BoardLabelsController,
  LabelsController,
} from './labels.controller.js';
import { LabelsService } from './labels.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';

@Module({
  imports: [AuthModule, BoardsModule, PrismaModule, RealtimeModule],
  controllers: [BoardLabelsController, LabelsController],
  providers: [LabelsService],
})
export class LabelsModule {}
