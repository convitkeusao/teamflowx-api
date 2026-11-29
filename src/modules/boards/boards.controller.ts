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
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { UpdateBoardDto } from './dto/update-board.dto.js';
import { BoardsService } from './boards.service.js';
@Controller(['projects/:projectId/boards', 'groups/:projectId/boards'])
export class ProjectBoardsController {
  constructor(private readonly boardsService: BoardsService) {}
  @Get()
  findAll(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.boardsService.findAllByGroup(currentUser.id, projectId);
  }
}
@Controller('boards')
export class BoardsController {
  constructor(private readonly boardsService: BoardsService) {}
  @Get(':boardId')
  findOne(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.boardsService.findOne(currentUser.id, boardId);
  }
  @RequireProjectWrite()
  @Patch(':boardId')
  update(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: UpdateBoardDto,
  ) {
    return this.boardsService.update(currentUser.id, boardId, dto);
  }
  @RequireProjectWrite()
  @Delete(':boardId')
  remove(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.boardsService.remove(currentUser.id, boardId);
  }
}
