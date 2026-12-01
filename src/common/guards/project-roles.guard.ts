import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../../modules/auth/strategies/jwt.strategy.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { canWriteProject } from '../../modules/projects/project-permissions.js';
import { measurePerformance } from '../http/request-performance.js';

export const boardWriteAccess = Symbol('boardWriteAccess');

export type BoardWriteAccess = { boardId: string; groupId: string; userId: string };

export type BoardWriteRequest = Request & {
  user?: AuthenticatedUser;
  [boardWriteAccess]?: BoardWriteAccess;
};

@Injectable()
export class ProjectWriteGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    return measurePerformance('authz', () =>
      this.authorize(context.switchToHttp().getRequest<BoardWriteRequest>()),
    );
  }

  private async authorize(request: BoardWriteRequest): Promise<boolean> {
    const { params, user } = request;
    if (!user) throw new UnauthorizedException();

    // Route parameters identify the resource being written. Task label removal
    // also has a labelId, but the task is the resource that scopes the write.
    const keys = [
      'projectId',
      'boardId',
      'taskId',
      'columnId',
      'labelId',
      'itemId',
      'commentId',
    ] as const;
    const key = keys.find((name) => params[name] !== undefined);
    const id = key && params[key];
    if (!key || typeof id !== 'string' || !isUUID(id)) {
      throw new BadRequestException('ID dự án hoặc tài nguyên không hợp lệ.');
    }

    const groupId = await measurePerformance('authz_resource', () => this.resolveProjectId(key, id));
    if (!groupId) throw new NotFoundException('Không tìm thấy tài nguyên.');

    const membership = await measurePerformance('authz_membership', () => this.prisma.membership.findUnique({
      where: { groupId_userId: { groupId, userId: user.id } },
      select: { role: true },
    }));
    if (!membership)
      throw new ForbiddenException('Bạn không phải thành viên của dự án.');
    if (!canWriteProject(membership.role)) {
      throw new ForbiddenException('Bạn chỉ có quyền xem trong dự án này.');
    }
    if (key === 'boardId') request[boardWriteAccess] = { boardId: id, groupId, userId: user.id };
    return true;
  }

  private async resolveProjectId(key: string, id: string) {
    const where = { id };
    const group = { groupId: true } as const;
    const board = { board: { select: group } } as const;
    const column = { column: { select: board } } as const;
    const task = { task: { select: column } } as const;

    switch (key) {
      case 'projectId':
        return id;
      case 'boardId':
        return (await this.prisma.board.findUnique({ where, select: group }))
          ?.groupId;
      case 'columnId':
        return (await this.prisma.column.findUnique({ where, select: board }))
          ?.board.groupId;
      case 'taskId':
        return (await this.prisma.task.findUnique({ where, select: column }))
          ?.column.board.groupId;
      case 'labelId':
        return (
          await this.prisma.boardLabel.findUnique({ where, select: board })
        )?.board.groupId;
      case 'itemId':
        return (
          await this.prisma.taskChecklistItem.findUnique({
            where,
            select: task,
          })
        )?.task.column.board.groupId;
      case 'commentId':
        return (
          await this.prisma.taskComment.findUnique({ where, select: task })
        )?.task.column.board.groupId;
    }
  }
}

export const RequireProjectWrite = () => UseGuards(ProjectWriteGuard);
