import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { ListActivitiesDto } from './dto/list-activities.dto.js';
import { ActivityService } from './activity.service.js';
@Controller('projects/:projectId/activities')
export class ProjectActivitiesController {
  constructor(private readonly activityService: ActivityService) {}

  @Get()
  findAll(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query() query: ListActivitiesDto,
  ) {
    return this.activityService.findByProject(currentUser.id, projectId, query);
  }
}

@Controller('boards/:boardId/activities')
export class BoardActivitiesController {
  constructor(private readonly activityService: ActivityService) {}
  @Get()
  findAll(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query() query: ListActivitiesDto,
  ) {
    return this.activityService.findByBoard(currentUser.id, boardId, query);
  }
}
@Controller('tasks/:taskId/activities')
export class TaskActivitiesController {
  constructor(private readonly activityService: ActivityService) {}
  @Get()
  findAll(
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query() query: ListActivitiesDto,
  ) {
    return this.activityService.findByTask(currentUser.id, taskId, query);
  }
}
