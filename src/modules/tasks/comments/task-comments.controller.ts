import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { RequireProjectWrite } from '../../../common/guards/project-roles.guard.js';
import type { AuthenticatedUser } from '../../auth/strategies/jwt.strategy.js';
import { TasksService } from '../tasks.service.js';
import { UpdateTaskCommentDto } from './dto/update-task-comment.dto.js';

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
