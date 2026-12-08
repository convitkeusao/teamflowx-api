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
import { UpdateChecklistItemDto } from './dto/update-checklist-item.dto.js';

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
