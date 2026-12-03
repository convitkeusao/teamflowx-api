import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ActivityAction, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BoardsService } from '../boards/boards.service.js';
import { withActivityTransaction } from '../activity/activity-transaction.js';
import { CreateColumnDto } from './dto/create-column.dto.js';
import { ReorderColumnsDto } from './dto/reorder-columns.dto.js';
import { UpdateColumnDto } from './dto/update-column.dto.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { REALTIME_EVENTS } from '../realtime/realtime.constants.js';
import { CreateColumnDividerDto } from './dto/create-column-divider.dto.js';
import { MoveColumnDividerDto } from './dto/move-column-divider.dto.js';

const columnSelect = {
  id: true,
  boardId: true,
  name: true,
  position: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ColumnSelect;

const dividerSelect = {
  id: true,
  columnId: true,
  afterTaskId: true,
  createdAt: true,
} satisfies Prisma.ColumnDividerSelect;

@Injectable()
export class ColumnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly boardsService: BoardsService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  async create(userId: string, boardId: string, dto: CreateColumnDto) {
    await this.boardsService.assertAccess(userId, boardId, 'write');

    const column = await withActivityTransaction(this.prisma, async (tx, record) => {
      const currentPosition = await tx.column.aggregate({
        where: { boardId },
        _max: { position: true },
      });

      const column = await tx.column.create({
        data: {
          boardId,
          name: dto.name,
          position:
            currentPosition._max.position === null
              ? 0
              : currentPosition._max.position + 1,
        },
        select: columnSelect,
      });
      record({
        boardId,
        action: ActivityAction.COLUMN_CREATED,
        metadata: {
          columnName: column.name,
          position: column.position,
        },
      });
      return column;
    });
    void this.realtime?.emitWithActor(
      boardId,
      REALTIME_EVENTS.COLUMN_CREATED,
      { columnId: column.id, column },
      userId,
    );
    return column;
  }

  async findAll(userId: string, boardId: string) {
    await this.boardsService.assertAccess(userId, boardId);

    return this.prisma.column.findMany({
      where: { boardId },
      orderBy: { position: 'asc' },
      select: columnSelect,
    });
  }

  async createDivider(
    userId: string,
    boardId: string,
    columnId: string,
    dto: CreateColumnDividerDto,
  ) {
    await this.boardsService.assertAccess(userId, boardId, 'write');
    const column = await this.prisma.column.findUnique({
      where: { id: columnId },
      select: { id: true, boardId: true },
    });
    if (!column) {
      throw new NotFoundException('Không tìm thấy column.');
    }
    if (column.boardId !== boardId) {
      throw new BadRequestException('Column không thuộc board này.');
    }

    if (dto.afterTaskId) {
      const task = await this.prisma.task.findUnique({
        where: { id: dto.afterTaskId },
        select: { columnId: true },
      });
      if (!task) {
        throw new NotFoundException('Không tìm thấy task.');
      }
      if (task.columnId !== columnId) {
        throw new BadRequestException('Task không thuộc column này.');
      }
    }

    const divider = await this.prisma.columnDivider.create({
      data: { columnId, afterTaskId: dto.afterTaskId ?? null },
      select: dividerSelect,
    });
    void this.realtime?.emitWithActor(
      boardId,
      REALTIME_EVENTS.COLUMN_DIVIDER_CREATED,
      { divider },
      userId,
    );
    return divider;
  }

  async moveDivider(
    userId: string,
    boardId: string,
    columnId: string,
    dividerId: string,
    { destinationColumnId, afterTaskId }: MoveColumnDividerDto,
  ) {
    await this.boardsService.assertAccess(userId, boardId, 'write');
    const divider = await this.prisma.$transaction(async (tx) => {
      const destination = await tx.column.findFirst({
        where: { id: destinationColumnId, boardId },
        select: { id: true },
      });
      if (!destination) throw new NotFoundException('Không tìm thấy cột đích.');

      if (afterTaskId) {
        const anchor = await tx.task.findFirst({
          where: { id: afterTaskId, columnId: destinationColumnId },
          select: { id: true },
        });
        if (!anchor) throw new BadRequestException('Task không thuộc cột đích.');
      }

      const [moved] = await tx.columnDivider.updateManyAndReturn({
        where: { id: dividerId, columnId, column: { boardId } },
        data: { columnId: destinationColumnId, afterTaskId },
        select: dividerSelect,
      });
      if (!moved) throw new NotFoundException('Không tìm thấy đường phân cách.');
      return moved;
    });
    void this.realtime?.emitWithActor(
      boardId,
      REALTIME_EVENTS.COLUMN_DIVIDER_MOVED,
      { divider, sourceColumnId: columnId },
      userId,
    );
    return divider;
  }

  async removeDivider(
    userId: string,
    boardId: string,
    columnId: string,
    dividerId: string,
  ) {
    await this.boardsService.assertAccess(userId, boardId, 'write');
    const column = await this.prisma.column.findUnique({
      where: { id: columnId },
      select: { id: true, boardId: true },
    });
    if (!column || column.boardId !== boardId) {
      throw new NotFoundException('Không tìm thấy column.');
    }

    const deleted = await this.prisma.columnDivider.deleteMany({
      where: { id: dividerId, columnId },
    });
    if (deleted.count !== 1) {
      throw new NotFoundException('Không tìm thấy đường phân cách.');
    }
    void this.realtime?.emitWithActor(
      boardId,
      REALTIME_EVENTS.COLUMN_DIVIDER_DELETED,
      { columnId, dividerId },
      userId,
    );
    return { message: 'Đã xóa đường phân cách.' };
  }

  async update(userId: string, columnId: string, dto: UpdateColumnDto, boardId?: string) {
    if (dto.name === undefined && dto.status === undefined) {
      throw new BadRequestException('Cần cung cấp tên hoặc trạng thái cột.');
    }

    const column = await this.getColumn(columnId);
    if (boardId !== undefined && boardId !== column.boardId) {
      throw new NotFoundException('Không tìm thấy cột trên bảng này.');
    }
    await this.boardsService.assertAccess(userId, column.boardId, 'write');

    const nameChanged = dto.name !== undefined && dto.name !== column.name;
    const statusChanged = dto.status !== undefined && dto.status !== column.status;
    const changed = nameChanged || statusChanged;
    const updatedColumn = await withActivityTransaction(this.prisma, async (tx, record) => {
      if (changed) {
        const updated = await tx.column.updateMany({
          where: { id: columnId, boardId: column.boardId },
          data: { ...(nameChanged && { name: dto.name }), ...(statusChanged && { status: dto.status }) },
        });
        if (updated.count !== 1) {
          throw new NotFoundException('Không tìm thấy column.');
        }

        record({
          boardId: column.boardId,
          action: ActivityAction.COLUMN_UPDATED,
          metadata: {
            ...(nameChanged && { oldName: column.name, newName: dto.name }),
            ...(statusChanged && { columnName: column.name, oldStatus: column.status, newStatus: dto.status }),
          },
        });
      }

      const updatedColumn = await tx.column.findUnique({
        where: { id: columnId },
        select: columnSelect,
      });
      if (!updatedColumn) {
        throw new NotFoundException('Không tìm thấy column.');
      }
      return updatedColumn;
    });
    if (changed) {
      void this.realtime?.emitWithActor(
        column.boardId,
        REALTIME_EVENTS.COLUMN_UPDATED,
        {
          columnId,
          column: updatedColumn,
          changes: {
            ...(nameChanged && { name: { old: column.name, new: updatedColumn.name } }),
            ...(statusChanged && { status: { old: column.status, new: updatedColumn.status } }),
          },
        },
        userId,
      );
    }
    return updatedColumn;
  }

  async remove(userId: string, columnId: string, boardId?: string) {
    const column = await this.getColumn(columnId);
    if (boardId !== undefined && boardId !== column.boardId) {
      throw new NotFoundException('Không tìm thấy cột trên bảng này.');
    }
    await this.boardsService.assertAccess(userId, column.boardId, 'write');

    const result = await withActivityTransaction(this.prisma, async (tx, record) => {
      await tx.$queryRaw`SELECT id FROM boards WHERE id = ${column.boardId}::uuid FOR UPDATE`;
      const [lockedColumn] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM columns WHERE id = ${columnId}::uuid AND board_id = ${column.boardId}::uuid FOR UPDATE
      `;
      if (!lockedColumn) throw new NotFoundException('Không tìm thấy cột.');

      if (await tx.task.count({ where: { columnId } })) {
        throw new ConflictException('Hãy chuyển các công việc sang cột khác trước khi xóa cột này.');
      }

      record({
        boardId: column.boardId,
        action: ActivityAction.COLUMN_DELETED,
        metadata: {
          columnName: column.name,
          position: column.position,
        },
      });

      const deleted = await tx.column.deleteMany({
        where: { id: columnId, boardId: column.boardId },
      });
      if (deleted.count !== 1) {
        throw new NotFoundException('Không tìm thấy column.');
      }

      const remaining = await tx.column.findMany({
        where: { boardId: column.boardId },
        orderBy: { position: 'asc' },
        select: { id: true },
      });
      for (const [position, item] of remaining.entries()) {
        await tx.column.updateMany({
          where: { id: item.id, boardId: column.boardId },
          data: { position },
        });
      }

      return {
        message: 'Đã xóa column.',
        columns: await tx.column.findMany({
          where: { boardId: column.boardId },
          orderBy: { position: 'asc' },
          select: columnSelect,
        }),
      };
    });
    void this.realtime?.emitWithActor(
      column.boardId,
      REALTIME_EVENTS.COLUMN_DELETED,
      {
        columnId,
        columnTitle: column.name,
        columns: result.columns,
      },
      userId,
    );
    return result;
  }

  async reorder(userId: string, boardId: string, dto: ReorderColumnsDto) {
    await this.boardsService.assertAccess(userId, boardId, 'write');

    if (new Set(dto.columnIds).size !== dto.columnIds.length) {
      throw new BadRequestException(
        'Danh sách column không được chứa ID trùng lặp.',
      );
    }

    const columns = await withActivityTransaction(this.prisma, async (tx, record) => {
      const [board] = await tx.$queryRaw<{ columnsLocked: boolean }[]>`
        SELECT columns_locked AS "columnsLocked" FROM boards WHERE id = ${boardId}::uuid FOR UPDATE
      `;
      if (!board) throw new NotFoundException('Không tìm thấy board.');
      if (board.columnsLocked) throw new ConflictException('Thứ tự cột đang bị khóa.');

      const columns = await tx.column.findMany({
        where: { boardId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, position: true },
      });
      const currentIds = new Set(columns.map(({ id }) => id));
      if (
        dto.columnIds.length !== currentIds.size ||
        dto.columnIds.some((id) => !currentIds.has(id))
      ) {
        throw new BadRequestException(
          'Danh sách phải chứa đầy đủ column thuộc board này và không được chứa column khác.',
        );
      }

      const currentPositions = new Map(
        columns.map(({ id, position }) => [id, position]),
      );
      for (const [position, id] of dto.columnIds.entries()) {
        if (currentPositions.get(id) !== position) {
          const updated = await tx.column.updateMany({
            where: { id, boardId },
            data: { position },
          });
          if (updated.count !== 1) {
            throw new NotFoundException('Không tìm thấy column.');
          }
        }
      }

      for (const [newPosition, id] of dto.columnIds.entries()) {
        const column = columns.find((item) => item.id === id);
        if (column && column.position !== newPosition) {
          record({
            boardId,
            action: ActivityAction.COLUMN_REORDERED,
            metadata: {
              columnName: column.name,
              oldPosition: column.position,
              newPosition,
            },
          });
        }
      }

      return tx.column.findMany({
        where: { boardId },
        orderBy: { position: 'asc' },
        select: columnSelect,
      });
    });
    const reordered = dto.columnIds.map((id, position) => ({ id, position }));
    if (reordered.length > 0) {
      void this.realtime?.emitWithActor(
        boardId,
        REALTIME_EVENTS.COLUMN_REORDERED,
        { columns: reordered },
        userId,
      );
    }
    return columns;
  }

  private async getColumn(columnId: string) {
    const column = await this.prisma.column.findUnique({
      where: { id: columnId },
      select: { id: true, boardId: true, name: true, position: true, status: true },
    });
    if (!column) {
      throw new NotFoundException('Không tìm thấy column.');
    }
    return column;
  }
}
