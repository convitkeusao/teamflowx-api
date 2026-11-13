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
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { RequireProjectWrite } from '../../common/guards/project-roles.guard.js';
import { ColumnsService } from './columns.service.js';
import { CreateColumnDto } from './dto/create-column.dto.js';
import { ReorderColumnsDto } from './dto/reorder-columns.dto.js';
import { UpdateColumnDto } from './dto/update-column.dto.js';
import { CreateColumnDividerDto } from './dto/create-column-divider.dto.js';
import { MoveColumnDividerDto } from './dto/move-column-divider.dto.js';

@Controller('boards/:boardId/columns')
export class BoardColumnsController {
  constructor(private readonly columnsService: ColumnsService) {}

  @RequireProjectWrite()
  @Post()
  create(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateColumnDto,
  ) {
    return this.columnsService.create(currentUser.id, boardId, dto);
  }

  @Get()
  findAll(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.columnsService.findAll(currentUser.id, boardId);
  }

  @RequireProjectWrite()
  @Patch('order')
  reorder(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: ReorderColumnsDto,
  ) {
    return this.columnsService.reorder(currentUser.id, boardId, dto);
  }

  @RequireProjectWrite()
  @Patch(':columnId')
  update(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Param('columnId', ParseUUIDPipe) columnId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: UpdateColumnDto,
  ) {
    return this.columnsService.update(currentUser.id, columnId, dto, boardId);
  }

  @RequireProjectWrite()
  @Delete(':columnId')
  remove(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Param('columnId', ParseUUIDPipe) columnId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.columnsService.remove(currentUser.id, columnId, boardId);
  }

  @RequireProjectWrite()
  @Post(':columnId/dividers')
  createDivider(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Param('columnId', ParseUUIDPipe) columnId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateColumnDividerDto,
  ) {
    return this.columnsService.createDivider(
      currentUser.id,
      boardId,
      columnId,
      dto,
    );
  }

  @RequireProjectWrite()
  @Patch(':columnId/dividers/:dividerId')
  moveDivider(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Param('columnId', ParseUUIDPipe) columnId: string,
    @Param('dividerId', ParseUUIDPipe) dividerId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: MoveColumnDividerDto,
  ) {
    return this.columnsService.moveDivider(currentUser.id, boardId, columnId, dividerId, dto);
  }

  @RequireProjectWrite()
  @Delete(':columnId/dividers/:dividerId')
  removeDivider(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Param('columnId', ParseUUIDPipe) columnId: string,
    @Param('dividerId', ParseUUIDPipe) dividerId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.columnsService.removeDivider(
      currentUser.id,
      boardId,
      columnId,
      dividerId,
    );
  }
}
