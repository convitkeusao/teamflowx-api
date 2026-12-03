import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ActivityAction, Prisma } from '../../generated/prisma/client.js';
import { BoardsService } from '../boards/boards.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { withActivityTransaction } from '../activity/activity-transaction.js';
import { CreateBoardLabelDto } from './dto/create-board-label.dto.js';
import { UpdateBoardLabelDto } from './dto/update-board-label.dto.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { REALTIME_EVENTS } from '../realtime/realtime.constants.js';

const boardLabelSelect = {
  id: true,
  boardId: true,
  name: true,
  color: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BoardLabelSelect;

@Injectable()
export class LabelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly boardsService: BoardsService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  async create(userId: string, boardId: string, dto: CreateBoardLabelDto) {
    await this.boardsService.assertAccess(userId, boardId, 'write');

    try {
      const label = await withActivityTransaction(this.prisma, async (tx, record) => {
        const label = await tx.boardLabel.create({
          data: {
            boardId,
            name: dto.name.trim(),
            color: dto.color,
          },
          select: boardLabelSelect,
        });
        record({
          boardId,
          action: ActivityAction.LABEL_CREATED,
          metadata: {
            labelId: label.id,
            labelName: label.name,
            color: label.color,
          },
        });
        return label;
      });
      void this.realtime?.emitWithActor(
        boardId,
        REALTIME_EVENTS.LABEL_CREATED,
        { labelId: label.id, label },
        userId,
      );
      return label;
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('Tên label đã được sử dụng trong board.');
      }

      throw error;
    }
  }

  async findAll(userId: string, boardId: string) {
    await this.boardsService.assertAccess(userId, boardId);

    return this.prisma.boardLabel.findMany({
      where: { boardId },
      orderBy: { name: 'asc' },
      select: boardLabelSelect,
    });
  }

  async update(userId: string, labelId: string, dto: UpdateBoardLabelDto) {
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('Cần cung cấp tên hoặc màu label.');
    }

    const label = await this.getLabel(labelId);
    await this.boardsService.assertAccess(userId, label.boardId, 'write');

    const data: Prisma.BoardLabelUpdateManyMutationInput = {};
    const name = dto.name?.trim() ?? label.name;
    const color = dto.color ?? label.color;
    const changed = name !== label.name || color !== label.color;
    if (dto.name !== undefined) {
      data.name = dto.name.trim();
    }
    if (dto.color !== undefined) {
      data.color = dto.color;
    }

    try {
      const updated = await withActivityTransaction(this.prisma, async (tx, record) => {
        const name = dto.name?.trim() ?? label.name;
        const color = dto.color ?? label.color;
        const changed = name !== label.name || color !== label.color;
        if (changed) {
          const updated = await tx.boardLabel.updateMany({
            where: { id: labelId, boardId: label.boardId },
            data,
          });
          if (updated.count !== 1) {
            throw new NotFoundException('Không tìm thấy label.');
          }

          record({
            boardId: label.boardId,
            action: ActivityAction.LABEL_UPDATED,
            metadata: {
              labelId,
              changes: {
                ...(name !== label.name
                  ? { name: { oldValue: label.name, newValue: name } }
                  : {}),
                ...(color !== label.color
                  ? { color: { oldValue: label.color, newValue: color } }
                  : {}),
              },
            },
          });
        }

        return tx.boardLabel.findUniqueOrThrow({
          where: { id: labelId },
          select: boardLabelSelect,
        });
      });
      if (changed) {
        void this.realtime?.emitWithActor(
          label.boardId,
          REALTIME_EVENTS.LABEL_UPDATED,
          {
            labelId,
            label: updated,
            changes: {
              ...(name !== label.name
                ? { name: { old: label.name, new: name } }
                : {}),
              ...(color !== label.color
                ? { color: { old: label.color, new: color } }
                : {}),
            },
          },
          userId,
        );
      }
      return updated;
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new ConflictException('Tên label đã được sử dụng trong board.');
      }

      throw error;
    }
  }

  async remove(userId: string, labelId: string) {
    const label = await this.getLabel(labelId);
    await this.boardsService.assertAccess(userId, label.boardId, 'write');

    const result = await withActivityTransaction(this.prisma, async (tx, record) => {
      record({
        boardId: label.boardId,
        action: ActivityAction.LABEL_DELETED,
        metadata: { labelId, labelName: label.name },
      });

      const deleted = await tx.boardLabel.deleteMany({
        where: { id: labelId, boardId: label.boardId },
      });
      if (deleted.count !== 1) {
        throw new NotFoundException('Không tìm thấy label.');
      }

      return { message: 'Đã xóa label.' };
    });
    void this.realtime?.emitWithActor(
      label.boardId,
      REALTIME_EVENTS.LABEL_DELETED,
      { labelId, labelTitle: label.name },
      userId,
    );
    return result;
  }

  private async getLabel(labelId: string) {
    const label = await this.prisma.boardLabel.findUnique({
      where: { id: labelId },
      select: { id: true, boardId: true, name: true, color: true },
    });
    if (!label) {
      throw new NotFoundException('Không tìm thấy label.');
    }
    return label;
  }

  private isUniqueConstraintError(error: unknown) {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }
}
