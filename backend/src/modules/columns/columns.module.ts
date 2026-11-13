import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { BoardsModule } from '../boards/boards.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { BoardColumnsController } from './columns.controller.js';
import { ColumnsService } from './columns.service.js';
import { RealtimeModule } from '../realtime/realtime.module.js';

@Module({
  imports: [AuthModule, BoardsModule, PrismaModule, RealtimeModule],
  controllers: [BoardColumnsController],
  providers: [ColumnsService],
})
export class ColumnsModule {}
