import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import {
  boardWriteAccess,
  RequireProjectWrite,
  type BoardWriteRequest,
} from '../../common/guards/project-roles.guard.js';
import { measurePerformance } from '../../common/http/request-performance.js';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { ListArchivedTasksDto } from './dto/list-archived-tasks.dto.js';
import { ListBoardTasksDto } from './dto/list-board-tasks.dto.js';
import { TasksService } from './tasks.service.js';

@Controller('boards/:boardId/tasks')
export class BoardTasksController {
  constructor(private readonly tasksService: TasksService) {}
  @RequireProjectWrite()
  @Post()
  create(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateTaskDto,
    @Req() request: BoardWriteRequest,
  ) {
    return measurePerformance('service', () =>
      this.tasksService.create(
        currentUser.id,
        boardId,
        dto,
        request[boardWriteAccess],
        currentUser,
      ),
    );
  }
  @Get()
  findAll(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query() query: ListBoardTasksDto,
  ) {
    return this.tasksService.findAllByBoard(currentUser.id, boardId, query);
  }

  @Get('archived')
  findArchived(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query() query: ListArchivedTasksDto,
  ) {
    return this.tasksService.findArchivedByBoard(
      currentUser.id,
      boardId,
      query,
    );
  }
}
