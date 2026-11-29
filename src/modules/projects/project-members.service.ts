import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { GroupRole } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class ProjectMembersService {
  constructor(private readonly prisma: PrismaService) {}

  async listMembers(userId: string, groupId: string) {
    await this.getProjectAccess(userId, groupId);

    const memberships = await this.prisma.membership.findMany({
      where: { groupId },
      orderBy: { joinedAt: 'asc' },
      select: {
        userId: true,
        role: true,
        joinedAt: true,
        tags: {
          orderBy: { tag: { name: 'asc' } },
          select: {
            tag: {
              select: { id: true, name: true, color: true },
            },
          },
        },
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            avatarUrl: true,
          },
        },
      },
    });

    return memberships.map(({ tags, ...membership }) => ({
      ...membership,
      tags: tags.map(({ tag }) => tag),
    }));
  }

  async changeMemberRole(
    actorId: string,
    groupId: string,
    targetUserId: string,
    role: Exclude<GroupRole, "OWNER">,
  ) {
    await this.requireRole(actorId, groupId, [GroupRole.OWNER]);
    const target = await this.prisma.membership.findUnique({
      where: {
        groupId_userId: { groupId, userId: targetUserId },
      },
      select: { role: true },
    });
    if (!target) {
      throw new NotFoundException('Không tìm thấy thành viên.');
    }
    if (target.role === GroupRole.OWNER) {
      throw new BadRequestException(
        'Không thể đổi role của owner. Hãy chuyển quyền sở hữu trước.',
      );
    }

    const updated = await this.prisma.membership.updateMany({
      where: {
        groupId,
        userId: targetUserId,
        role: target.role,
      },
      data: { role },
    });
    if (updated.count !== 1) {
      throw new ConflictException(
        'Role thành viên đã thay đổi. Vui lòng tải lại danh sách.',
      );
    }

    return { userId: targetUserId, role };
  }

  async removeMember(actorId: string, groupId: string, targetUserId: string) {
    await this.requireRole(actorId, groupId, [GroupRole.OWNER]);
    const target = await this.prisma.membership.findUnique({
      where: {
        groupId_userId: { groupId, userId: targetUserId },
      },
      select: { role: true },
    });
    if (!target) {
      throw new NotFoundException('Không tìm thấy thành viên.');
    }
    if (target.role === GroupRole.OWNER) {
      throw new ForbiddenException(
        'Không thể xóa owner. Hãy chuyển quyền sở hữu trước.',
      );
    }

    const removed = await this.prisma.membership.deleteMany({
      where: {
        groupId,
        userId: targetUserId,
        role: target.role,
      },
    });
    if (removed.count !== 1) {
      throw new ConflictException(
        'Thành viên đã thay đổi. Vui lòng tải lại danh sách.',
      );
    }

    return { message: 'Đã xóa thành viên khỏi project.' };
  }

  async leaveProject(userId: string, groupId: string) {
    const { membership } = await this.getProjectAccess(userId, groupId);
    if (membership.role === GroupRole.OWNER) {
      throw new ForbiddenException(
        'Owner cần chuyển quyền sở hữu trước khi rời project.',
      );
    }

    const removed = await this.prisma.membership.deleteMany({
      where: {
        groupId,
        userId,
        role: membership.role,
      },
    });
    if (removed.count !== 1) {
      throw new ConflictException(
        'Membership đã thay đổi. Vui lòng tải lại project.',
      );
    }

    return { message: 'Bạn đã rời project.' };
  }

  async transferOwnership(
    actorId: string,
    groupId: string,
    newOwnerId: string,
  ) {
    if (actorId === newOwnerId) {
      throw new BadRequestException('Bạn hiện đã là owner của project.');
    }
    await this.requireRole(actorId, groupId, [GroupRole.OWNER]);

    await this.prisma.$transaction(async (tx) => {
      const oldOwner = await tx.membership.updateMany({
        where: {
          groupId,
          userId: actorId,
          role: GroupRole.OWNER,
        },
        data: { role: GroupRole.MEMBER },
      });
      if (oldOwner.count !== 1) {
        throw new ForbiddenException(
          'Chỉ owner hiện tại mới có thể chuyển quyền.',
        );
      }

      const newOwner = await tx.membership.updateMany({
        where: {
          groupId,
          userId: newOwnerId,
          role: GroupRole.MEMBER,
        },
        data: { role: GroupRole.OWNER },
      });
      if (newOwner.count !== 1) {
        throw new BadRequestException(
          'Người nhận quyền phải là thành viên hiện tại của project.',
        );
      }
    });

    return { message: 'Đã chuyển quyền sở hữu project.' };
  }

  async getProjectAccess(userId: string, groupId: string) {
    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      select: {
        id: true,
        name: true,
        description: true,
        requireTaskReview: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!group) {
      throw new NotFoundException('Không tìm thấy project.');
    }

    const membership = await this.prisma.membership.findUnique({
      where: {
        groupId_userId: { groupId, userId },
      },
      select: { role: true, joinedAt: true },
    });
    if (!membership) {
      throw new ForbiddenException('Bạn không phải thành viên của project này.');
    }

    return { group, membership };
  }

  async requireRole(
    userId: string,
    groupId: string,
    allowedRoles: GroupRole[],
  ) {
    const access = await this.getProjectAccess(userId, groupId);
    if (!allowedRoles.includes(access.membership.role)) {
      throw new ForbiddenException(
        'Bạn không có quyền thực hiện thao tác này.',
      );
    }
    return access;
  }
}
