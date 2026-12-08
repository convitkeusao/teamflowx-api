import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { canManageProject, canWriteProject } from '../projects/project-permissions.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { isPrismaError } from '../../prisma/prisma-error.js';
import { UpdateBoardDto } from './dto/update-board.dto.js';
import type { KanbanTemplate } from '../../common/types/api-contracts.js';
import { kanbanTemplates } from './kanban-templates.js';

const boardSelect = {
  id: true,
  groupId: true,
  name: true,
  description: true,
  columnsLocked: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  creator: {
    select: {
      id: true,
      fullName: true,
      avatarUrl: true,
    },
  },
} satisfies Prisma.BoardSelect;

@Injectable()
export class BoardsService {
  constructor(private readonly prisma: PrismaService) {}

  async createInTransaction(
    tx: Prisma.TransactionClient,
    userId: string,
    groupId: string,
    name: string,
    template: KanbanTemplate = 'software',
  ) {
    const board = await tx.board.create({
      data: {
        groupId,
        name,
        createdBy: userId,
      },
      select: boardSelect,
    });

    const columns = kanbanTemplates[template];
    if (columns.length) await tx.column.createMany({
      data: columns.map((column, position) => ({
        boardId: board.id,
        ...column,
        position,
        updatedAt: new Date(),
      })),
    });

    return board;
  }

  async findAllByGroup(userId: string, groupId: string) {
    await this.getGroupAccess(userId, groupId);

    return this.prisma.board.findMany({
      where: { groupId },
      orderBy: { createdAt: 'desc' },
      select: boardSelect,
    });
  }

  async findOne(userId: string, boardId: string, access: 'read' | 'write' | 'manage' = 'read') {
    const board = await this.prisma.board.findUnique({
      where: { id: boardId },
      select: boardSelect,
    });
    if (!board) {
      throw new NotFoundException('Không tìm thấy board.');
    }

    await this.getGroupAccess(userId, board.groupId, access);
    return board;
  }

  /** Check permissions without fetching the board payload or its creator. */
  async assertAccess(userId: string, boardId: string, access: 'read' | 'write' | 'manage' = 'read') {
    const board = await this.getBoard(boardId);
    await this.getGroupAccess(userId, board.groupId, access);
    return board;
  }

  async update(userId: string, boardId: string, dto: UpdateBoardDto) {
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('Cần cung cấp tên hoặc mô tả board.');
    }

    const board = await this.getBoard(boardId);
    await this.getGroupAccess(userId, board.groupId, 'write');

    const data: Prisma.BoardUpdateInput = {};
    if (dto.name !== undefined) {
      data.name = dto.name;
    }
    if (dto.description !== undefined) {
      data.description = dto.description;
    }
    if (dto.columnsLocked !== undefined) {
      data.columnsLocked = dto.columnsLocked;
    }

    try {
      return await this.prisma.board.update({
        where: { id: boardId, groupId: board.groupId },
        data,
        select: boardSelect,
      });
    } catch (error) {
      if (isPrismaError(error, 'P2025')) {
        throw new NotFoundException('Không tìm thấy board.');
      }
      throw error;
    }
  }

  async remove(userId: string, boardId: string) {
    const board = await this.getBoard(boardId);
    await this.getGroupAccess(userId, board.groupId, 'write');

    const deleted = await this.prisma.board.deleteMany({
      where: { id: boardId, groupId: board.groupId },
    });
    if (deleted.count !== 1) {
      throw new NotFoundException('Không tìm thấy board.');
    }

    return { message: 'Đã xóa board.' };
  }

  private async getBoard(boardId: string) {
    const board = await this.prisma.board.findUnique({
      where: { id: boardId },
      select: { id: true, groupId: true },
    });
    if (!board) {
      throw new NotFoundException('Không tìm thấy board.');
    }
    return board;
  }

  private async getGroupAccess(userId: string, groupId: string, access: 'read' | 'write' | 'manage' = 'read') {
    const membership = await this.prisma.membership.findUnique({
      where: { groupId_userId: { groupId, userId } },
      select: { role: true },
    });
    if (!membership) {
      const group = await this.prisma.group.findUnique({
        where: { id: groupId },
        select: { id: true },
      });
      if (!group) {
        throw new NotFoundException('Không tìm thấy project.');
      }
      throw new ForbiddenException('Bạn không phải thành viên của project này.');
    }
    if (access === 'write' && !canWriteProject(membership.role)) {
      throw new ForbiddenException('Vai trò chỉ xem không thể thay đổi dữ liệu dự án.');
    }
    if (access === 'manage' && !canManageProject(membership.role)) {
      throw new ForbiddenException('Chỉ chủ dự án hoặc quản trị viên có thể xóa task vĩnh viễn.');
    }

    return membership;
  }
}
