import { boardWriteAccess, RequireProjectWrite, type BoardWriteRequest } from '../../common/guards/project-roles.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { measurePerformance } from '../../common/http/request-performance.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { ListBoardTasksDto } from './dto/list-board-tasks.dto.js';
import { ListMyTasksDto } from './dto/list-my-tasks.dto.js';
import { ListArchivedTasksDto } from './dto/list-archived-tasks.dto.js';
import { CreateChecklistItemDto } from './dto/create-checklist-item.dto.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { MoveTaskDto } from './dto/move-task.dto.js';
import { ReorderChecklistItemsDto } from './dto/reorder-checklist-items.dto.js';
import { SetTaskLabelsDto } from './dto/set-task-labels.dto.js';
import { UpdateChecklistItemDto } from './dto/update-checklist-item.dto.js';
import { UpdateTaskDto } from './dto/update-task.dto.js';
import { SetTaskCoverDto } from './dto/set-task-cover.dto.js';
import { TasksService } from './tasks.service.js';
import { CreateTaskCommentDto } from './dto/create-task-comment.dto.js';
import { ListTaskCommentsDto } from './dto/list-task-comments.dto.js';
import { UpdateTaskCommentDto } from './dto/update-task-comment.dto.js';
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
      this.tasksService.create(currentUser.id, boardId, dto, request[boardWriteAccess], currentUser),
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
    return this.tasksService.findArchivedByBoard(currentUser.id, boardId, query);
  }
}
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}
  @Get('mine')
  findMine(@CurrentUser() user: AuthenticatedUser, @Query() query: ListMyTasksDto) {
    return this.tasksService.findAssignedToUser(user.id, query);
  }

  @Get('mine/due-soon')
  findMyDueSoon(@CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.countDueSoon(user.id);
  }
  @Get(':taskId/github')
  findGitHubPullRequest(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tasksService.findGitHubPullRequest(user.id, taskId);
  }

  @Get(':taskId')
  findOne(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.findOne(currentUser.id, taskId);
  }
  @RequireProjectWrite()
  @Post(':taskId/comments')
  createComment(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateTaskCommentDto,
  ) {
    return this.tasksService.createComment(currentUser.id, taskId, dto);
  }
  @Get(':taskId/comments')
  findComments(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query() pagination: ListTaskCommentsDto,
  ) {
    return this.tasksService.findComments(currentUser.id, taskId, pagination);
  }
  @RequireProjectWrite()
  @Post(':taskId/checklist')
  createChecklistItem(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateChecklistItemDto,
  ) {
    return this.tasksService.createChecklistItem(currentUser.id, taskId, dto);
  }
  @Get(':taskId/checklist')
  findChecklistItems(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.findChecklistItems(currentUser.id, taskId);
  }
  @RequireProjectWrite()
  @Patch(':taskId/checklist/reorder')
  reorderChecklistItems(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: ReorderChecklistItemsDto,
  ) {
    return this.tasksService.reorderChecklistItems(currentUser.id, taskId, dto);
  }
  @RequireProjectWrite()
  @Patch(':taskId/move')
  move(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: MoveTaskDto,
  ) {
    return this.tasksService.move(currentUser.id, taskId, dto);
  }
  @RequireProjectWrite()
  @Put(':taskId/labels')
  setLabels(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: SetTaskLabelsDto,
  ) {
    return this.tasksService.setLabels(currentUser.id, taskId, dto);
  }
  @RequireProjectWrite()
  @Delete(':taskId/labels/:labelId')
  removeLabel(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Param('labelId', ParseUUIDPipe) labelId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.removeLabel(currentUser.id, taskId, labelId);
  }
  @RequireProjectWrite()
  @Patch(':taskId/cover')
  setCover(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: SetTaskCoverDto,
  ) {
    return this.tasksService.setCover(currentUser.id, taskId, dto.cover, dto.thumbnail);
  }
  @RequireProjectWrite()
  @Patch(':taskId')
  update(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: UpdateTaskDto,
  ) {
    return measurePerformance('service', () => this.tasksService.update(currentUser.id, taskId, dto, currentUser));
  }
  @RequireProjectWrite()
  @Patch(':taskId/archive')
  archive(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.setArchived(currentUser.id, taskId, true);
  }
  @RequireProjectWrite()
  @Patch(':taskId/restore')
  restore(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.setArchived(currentUser.id, taskId, false);
  }
  @RequireProjectWrite()
  @Delete(':taskId')
  remove(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.remove(currentUser.id, taskId);
  }
}
@Controller('checklist')
export class ChecklistItemsController {
  constructor(private readonly tasksService: TasksService) {}
  @RequireProjectWrite()
  @Patch(':itemId')
  update(
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: UpdateChecklistItemDto,
  ) {
    return this.tasksService.updateChecklistItem(currentUser.id, itemId, dto);
  }
  @RequireProjectWrite()
  @Delete(':itemId')
  remove(
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.removeChecklistItem(currentUser.id, itemId);
  }
}
@Controller('comments')
export class TaskCommentsController {
  constructor(private readonly tasksService: TasksService) {}
  @RequireProjectWrite()
  @Patch(':commentId')
  update(
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: UpdateTaskCommentDto,
  ) {
    return this.tasksService.updateComment(currentUser.id, commentId, dto);
  }
  @RequireProjectWrite()
  @Delete(':commentId')
  remove(
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.tasksService.removeComment(currentUser.id, commentId);
  }
}
