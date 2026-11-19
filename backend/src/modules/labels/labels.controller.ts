import { RequireProjectWrite } from '../../common/guards/project-roles.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { CreateBoardLabelDto } from './dto/create-board-label.dto.js';
import { UpdateBoardLabelDto } from './dto/update-board-label.dto.js';
import { LabelsService } from './labels.service.js';
type AuthenticatedRequest = Request & { user: AuthenticatedUser };
@Controller('boards/:boardId/labels')
export class BoardLabelsController {
  constructor(private readonly labelsService: LabelsService) {}
  @RequireProjectWrite()
  @Post()
  create(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateBoardLabelDto,
  ) {
    return this.labelsService.create(currentUser.id, boardId, dto);
  }
  @Get()
  findAll(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.labelsService.findAll(currentUser.id, boardId);
  }
}
@Controller('labels')
export class LabelsController {
  constructor(private readonly labelsService: LabelsService) {}
  @RequireProjectWrite()
  @Patch(':labelId')
  update(
    @Param('labelId', ParseUUIDPipe) labelId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: UpdateBoardLabelDto,
  ) {
    return this.labelsService.update(currentUser.id, labelId, dto);
  }
  @RequireProjectWrite()
  @Delete(':labelId')
  remove(
    @Param('labelId', ParseUUIDPipe) labelId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.labelsService.remove(currentUser.id, labelId);
  }
}
