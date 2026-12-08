import { RequireProjectWrite } from '../../common/guards/project-roles.guard.js';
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
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { ListMyTasksDto } from './dashboard/dto/list-my-tasks.dto.js';
import { CreateChecklistItemDto } from './checklists/dto/create-checklist-item.dto.js';
import { MoveTaskDto } from './dto/move-task.dto.js';
import { ReorderChecklistItemsDto } from './checklists/dto/reorder-checklist-items.dto.js';
import { SetTaskLabelsDto } from './dto/set-task-labels.dto.js';
import { UpdateTaskDto } from './dto/update-task.dto.js';
import { SetTaskCoverDto } from './dto/set-task-cover.dto.js';
import { TasksService } from './tasks.service.js';
import { CreateTaskCommentDto } from './comments/dto/create-task-comment.dto.js';
import { ListTaskCommentsDto } from './comments/dto/list-task-comments.dto.js';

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
