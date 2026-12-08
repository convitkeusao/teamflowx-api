import { isUUID } from 'class-validator';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BoardsService } from '../boards/boards.service.js';
import { createHash, randomBytes } from 'crypto';
import { GroupRole, Prisma } from '../../generated/prisma/client.js';
import { resolveFrontendUrl } from '../../config/frontend-url.js';
import { SecretCipher } from '../../common/crypto/secret-cipher.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { isPrismaError } from '../../prisma/prisma-error.js';
import type { CreateProjectDto } from './dto/create-project.dto.js';
import type { CreateProjectTagDto } from './dto/create-project-tag.dto.js';
import type { UpdateProjectDto } from './dto/update-project.dto.js';
import { ProjectMembersService } from './project-members.service.js';
import { ProjectGitHubService } from './project-github.service.js';
import type { GitHubRepositoryPermission } from './dto/invite-project-member.dto.js';

const GROUP_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVITATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const INVITATION_OUTBOX_PREFIX = 'invitation-';
const INVALID_INVITATION_MESSAGE =
  'Lời mời không hợp lệ, đã hết hạn hoặc đã được sử dụng.';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipher,
    private readonly configService: ConfigService,
    private readonly boards: BoardsService,
    @Optional() private readonly github?: ProjectGitHubService,
    @Optional() private readonly projectMembers: ProjectMembersService = new ProjectMembersService(prisma),
  ) {}

  async createProject(userId: string, dto: CreateProjectDto) {
    const { name, description, githubSetupTicket, githubInstallationId, githubRepositoryId } = dto;
    let repository: Awaited<ReturnType<ProjectGitHubService['verifyRepository']>> | undefined;
    if (githubSetupTicket != null || githubInstallationId != null || githubRepositoryId != null) {
      if (!githubSetupTicket || !githubInstallationId || !githubRepositoryId) {
        throw new BadRequestException('Thông tin liên kết GitHub chưa đầy đủ.');
      }
      if (!this.github) throw new ServiceUnavailableException('Chưa cấu hình GitHub App.');
      repository = await this.github.verifyRepository(userId, githubSetupTicket, githubInstallationId, githubRepositoryId);
    }
    return this.prisma.$transaction(async (tx) => {
      const group = await tx.group.create({
        data: { name, description, ...repository },
        select: {
          id: true,
          name: true,
          description: true,
          requireTaskReview: true,
          githubRepositoryName: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.membership.create({
        data: {
          groupId: group.id,
          userId,
          role: GroupRole.OWNER,
        },
      });

      const template = dto.template ?? (dto.blank === true ? 'blank' : 'software');
      await this.boards.createInTransaction(tx, userId, group.id, 'Kanban', template);

      return { ...group, role: GroupRole.OWNER };
    });
  }

  async listMyProjects(userId: string) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId },
      orderBy: { joinedAt: 'desc' },
      select: {
        role: true,
        joinedAt: true,
        group: {
          select: {
            id: true,
            name: true,
            description: true,
            requireTaskReview: true,
            githubRepositoryName: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    return memberships.map(({ group, role, joinedAt }) => ({
      ...group,
      role,
      joinedAt,
    }));
  }

  async getProject(userId: string, groupId: string) {
    const { group, membership } = await this.projectMembers.getProjectAccess(userId, groupId);
    return { ...group, role: membership.role };
  }

  listMembers(userId: string, groupId: string) {
    return this.projectMembers.listMembers(userId, groupId);
  }

  async listTags(userId: string, groupId: string) {
    await this.projectMembers.getProjectAccess(userId, groupId);

    const storedTags = await this.prisma.groupTag.findMany({
      where: { groupId },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        color: true,
        _count: { select: { assignments: true } },
      },
    });
    return storedTags.map(({ _count, ...tag }) => ({
      ...tag,
      memberCount: _count.assignments,
    }));
  }

  async createTag(actorId: string, groupId: string, { name, color }: CreateProjectTagDto) {
    await this.projectMembers.requireRole(actorId, groupId, [GroupRole.OWNER]);
    const normalizedName = name.toLocaleLowerCase('vi');
    if (normalizedName.length > 40) throw new BadRequestException('Tên nhãn quá dài.');

    try {
      const tag = await this.prisma.groupTag.create({
        data: { groupId, name, normalizedName, color },
        select: { id: true, name: true, color: true },
      });
      return { ...tag, memberCount: 0 };
    } catch (error) {
      if (isPrismaError(error, 'P2002')) throw new ConflictException('Tên nhãn đã tồn tại.', { cause: error });
      throw error;
    }
  }

  async assignTag(
    actorId: string,
    groupId: string,
    targetUserId: string,
    tagId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { target } = await this.authorizeMemberTagChange(
        tx,
        actorId,
        groupId,
        targetUserId,
      );

      const tag = await tx.groupTag.findUnique({
        where: { id: tagId },
        select: { groupId: true },
      });
      if (!tag) {
        throw new NotFoundException('Không tìm thấy tag.');
      }
      if (tag.groupId !== groupId) {
        throw new BadRequestException('Có tag không thuộc project này.');
      }

      const existing = await tx.groupMembershipTag.findUnique({
        where: {
          membershipId_tagId: { membershipId: target.id, tagId },
        },
      });
      if (existing) {
        throw new ConflictException('Tag đã được gán cho thành viên này.');
      }

      try {
        await tx.groupMembershipTag.create({
          data: {
            groupId,
            membershipId: target.id,
            tagId,
          },
        });
      } catch (error) {
        if (isPrismaError(error, 'P2002')) {
          throw new ConflictException('Tag đã được gán cho thành viên này.');
        }
        throw error;
      }

      return {
        userId: targetUserId,
        tags: await this.getMemberTags(tx, groupId, target.id),
      };
    });
  }

  async setMemberTags(
    actorId: string,
    groupId: string,
    targetUserId: string,
    requestedTags: string[],
  ) {
    if (requestedTags.some((id) => !isUUID(id, '4'))) {
      throw new BadRequestException('Nhãn không hợp lệ.');
    }
    const requestedTagIds = [...new Set(requestedTags.map((id) => id.toLowerCase()))];

    return this.prisma.$transaction(async (tx) => {
      const { target } = await this.authorizeMemberTagChange(
        tx,
        actorId,
        groupId,
        targetUserId,
      );
      if (requestedTagIds.length > 0) {
        const stored = await tx.groupTag.count({
          where: { groupId, id: { in: requestedTagIds } },
        });
        if (stored !== requestedTagIds.length) {
          throw new BadRequestException('Nhãn không thuộc dự án này hoặc không hợp lệ.');
        }
      }
      const currentAssignments = await tx.groupMembershipTag.findMany({
        where: { groupId, membershipId: target.id },
        select: { tagId: true },
      });
      const requestedTagIdSet = new Set(requestedTagIds);
      const removedTagIds = currentAssignments
        .filter(({ tagId }) => !requestedTagIdSet.has(tagId))
        .map(({ tagId }) => tagId);

      if (removedTagIds.length > 0) {
        await tx.groupMembershipTag.deleteMany({
          where: {
            groupId,
            membershipId: target.id,
            tagId: { in: removedTagIds },
          },
        });
      }

      const currentTagIdSet = new Set(
        currentAssignments.map(({ tagId }) => tagId),
      );
      const newTagIds = requestedTagIds.filter(
        (tagId) => !currentTagIdSet.has(tagId),
      );
      if (newTagIds.length > 0) {
        await tx.groupMembershipTag.createMany({
          data: newTagIds.map((tagId) => ({
            groupId,
            membershipId: target.id,
            tagId,
          })),
          skipDuplicates: true,
        });
      }

      return {
        userId: targetUserId,
        tags: await this.getMemberTags(tx, groupId, target.id),
      };
    });
  }

  async removeTagFromMember(
    actorId: string,
    groupId: string,
    targetUserId: string,
    tagId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { target } = await this.authorizeMemberTagChange(
        tx,
        actorId,
        groupId,
        targetUserId,
      );

      const tag = await tx.groupTag.findUnique({
        where: { id: tagId },
        select: { groupId: true },
      });
      if (!tag) {
        throw new NotFoundException('Không tìm thấy tag.');
      }
      if (tag.groupId !== groupId) {
        throw new BadRequestException('Tag không thuộc project này.');
      }

      const removed = await tx.groupMembershipTag.deleteMany({
        where: { groupId, membershipId: target.id, tagId },
      });
      if (removed.count !== 1) {
        throw new NotFoundException('Tag chưa được gán cho thành viên này.');
      }

      return {
        userId: targetUserId,
        tags: await this.getMemberTags(tx, groupId, target.id),
      };
    });
  }

  async updateProject(userId: string, groupId: string, { name, description, requireTaskReview }: UpdateProjectDto) {
    await this.projectMembers.requireRole(userId, groupId, [GroupRole.OWNER]);
    if (name === undefined && description === undefined && requireTaskReview === undefined) {
      throw new BadRequestException('Cần cung cấp thông tin cần cập nhật.');
    }

    return this.prisma.group.update({
      where: { id: groupId },
      data: { name, description, requireTaskReview },
      select: {
        id: true,
        name: true,
        description: true,
        requireTaskReview: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async listInvitations(userId: string, groupId: string) {
    await this.projectMembers.requireRole(userId, groupId, [GroupRole.OWNER]);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const invitations = await tx.groupInvitation.findMany({
        where: { groupId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          tokenHash: true,
          createdAt: true,
          expiresAt: true,
          acceptedAt: true,
          revokedAt: true,
          githubUsername: true,
          githubPermission: true,
          githubStatus: true,
          githubError: true,
          invitedBy: {
            select: { id: true, fullName: true },
          },
        },
      });
      if (invitations.length === 0) return [];

      const deliveries = await tx.mailOutbox.findMany({
        where: {
          id: { in: invitations.map(({ tokenHash }) => INVITATION_OUTBOX_PREFIX + tokenHash) },
        },
        select: { id: true, outcome: true },
      });
      const deliveryById = new Map(deliveries.map(({ id, outcome }) => [id, outcome ?? 'queued']));

      return invitations.map(({ tokenHash, ...invitation }) => {
        let status: 'pending' | 'accepted' | 'revoked' | 'expired' = 'pending';
        if (invitation.acceptedAt) status = 'accepted';
        else if (invitation.revokedAt) status = 'revoked';
        else if (invitation.expiresAt <= now) status = 'expired';

        return {
          ...invitation,
          status,
          deliveryStatus: deliveryById.get(INVITATION_OUTBOX_PREFIX + tokenHash) ?? null,
        };
      });
    }, { isolationLevel: 'RepeatableRead' });
  }

  async createInvitation(userId: string, groupId: string, email: string, githubUsername?: string, githubPermission?: GitHubRepositoryPermission) {
    await this.projectMembers.requireRole(userId, groupId, [GroupRole.OWNER]);
    if (githubUsername) {
      const project = await this.prisma.group.findUnique({ where: { id: groupId }, select: { githubRepositoryId: true } });
      if (!project?.githubRepositoryId) throw new BadRequestException('Dự án chưa liên kết kho mã GitHub.');
    }
    const github = { githubUsername: githubUsername ?? null, githubPermission: githubPermission ?? null, githubStatus: null, githubError: null };
    const normalizedEmail = email.trim().toLowerCase();
    const currentMembership = await this.prisma.membership.findFirst({
      where: {
        groupId,
        user: { is: { email: normalizedEmail } },
      },
      select: { userId: true },
    });

    if (currentMembership) {
      throw new ConflictException('Người này đã là thành viên của project.');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + GROUP_INVITATION_TTL_MS);
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = this.hashInvitationToken(rawToken);
    const existing = await this.prisma.groupInvitation.findUnique({
      where: {
        groupId_email: { groupId, email: normalizedEmail },
      },
      select: {
        id: true,
        acceptedAt: true,
        revokedAt: true,
        expiresAt: true,
      },
    });

    const invitationUrl = new URL(
      '/accept-project-invitation',
      resolveFrontendUrl(this.configService),
    );
    invitationUrl.searchParams.set('token', rawToken);

    const encryptedUrl = this.cipher.encrypt(invitationUrl.toString());
    let invitationId: string;

    try {
      invitationId = await this.prisma.$transaction(async (tx) => {
        let id: string;
        if (existing) {
          const isPending =
            !existing.acceptedAt &&
            !existing.revokedAt &&
            existing.expiresAt > now;
          if (isPending) {
            throw new ConflictException('Lời mời đang chờ phản hồi.');
          }

          const updated = await tx.groupInvitation.updateMany({
            where: {
              id: existing.id,
              OR: [
                { acceptedAt: { not: null } },
                { revokedAt: { not: null } },
                { expiresAt: { lte: now } },
              ],
            },
            data: {
              invitedById: userId,
              tokenHash,
              expiresAt,
              acceptedAt: null,
              revokedAt: null,
              createdAt: now,
              ...github,
            },
          });

          if (updated.count !== 1) {
            throw new ConflictException(
              'Lời mời đã được thay đổi. Vui lòng tải lại danh sách.',
            );
          }

          id = existing.id;
        } else {
          const invitation = await tx.groupInvitation.create({
            data: {
              groupId,
              email: normalizedEmail,
              invitedById: userId,
              tokenHash,
              expiresAt,
              ...github,
            },
            select: { id: true },
          });
          id = invitation.id;
        }
        await tx.mailOutbox.create({
          data: {
            id: INVITATION_OUTBOX_PREFIX + tokenHash,
            kind: 'invitation',
            reference: id,
            context: tokenHash,
            secret: encryptedUrl,
          },
        });
        return id;
      });
    } catch (error) {
      if (isPrismaError(error, 'P2002')) {
        throw new ConflictException('Lời mời đang chờ phản hồi.');
      }
      throw error;
    }

    return {
      message: 'Đã tạo lời mời tham gia project.',
      invitation: {
        id: invitationId,
        email: normalizedEmail,
        expiresAt,
      },
    };
  }

  async sendGitHubInvitation(userId: string, groupId: string, invitationId: string, ticket: string) {
    await this.projectMembers.requireRole(userId, groupId, [GroupRole.OWNER]);
    if (!this.github) throw new ServiceUnavailableException('Chưa cấu hình GitHub App.');
    const where = {
      id: invitationId,
      groupId,
      revokedAt: null,
      OR: [{ acceptedAt: { not: null } }, { expiresAt: { gt: new Date() } }],
    };
    const invitation = await this.prisma.groupInvitation.findFirst({
      where,
      select: {
        tokenHash: true, githubUsername: true, githubPermission: true, githubStatus: true,
        group: { select: { githubInstallationId: true, githubRepositoryId: true } },
      },
    });
    if (!invitation?.githubUsername || !invitation.group.githubInstallationId || !invitation.group.githubRepositoryId ||
      (invitation.githubPermission !== 'pull' && invitation.githubPermission !== 'push')) {
      throw new NotFoundException('Không tìm thấy lời mời GitHub còn hiệu lực.');
    }
    if (invitation.githubStatus === 'sent' || invitation.githubStatus === 'access_granted') {
      return { status: invitation.githubStatus };
    }
    const current = { ...where, tokenHash: invitation.tokenHash };
    let status: 'access_granted' | 'sent';
    try {
      status = await this.github.inviteCollaborator(
        userId, ticket, invitation.group.githubInstallationId, invitation.group.githubRepositoryId,
        invitation.githubUsername, invitation.githubPermission,
      );
    } catch (error) {
      await this.prisma.groupInvitation.updateMany({
        where: { ...current, OR: [{ githubStatus: null }, { githubStatus: 'failed' }] },
        data: { githubStatus: 'failed', githubError: error instanceof HttpException ? error.message : 'Không gửi được lời mời GitHub.' },
      });
      throw error;
    }
    await this.prisma.groupInvitation.updateMany({
      where: current,
      data: { githubStatus: status, githubError: null },
    });
    return { status };
  }

  async revokeInvitation(
    userId: string,
    groupId: string,
    invitationId: string,
  ) {
    await this.projectMembers.requireRole(userId, groupId, [GroupRole.OWNER]);
    const now = new Date();
    const revoked = await this.prisma.groupInvitation.updateMany({
      where: {
        id: invitationId,
        groupId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { revokedAt: now },
    });

    if (revoked.count !== 1) {
      const invitation = await this.prisma.groupInvitation.findFirst({
        where: { id: invitationId, groupId },
        select: { id: true },
      });
      if (!invitation) {
        throw new NotFoundException('Không tìm thấy lời mời.');
      }
      throw new ConflictException('Lời mời không còn ở trạng thái chờ.');
    }

    return { message: 'Đã thu hồi lời mời.' };
  }

  async acceptInvitation(
    userId: string,
    email: string | null,
    rawToken: string,
  ) {
    if (!INVITATION_TOKEN_PATTERN.test(rawToken)) {
      throw new BadRequestException(INVALID_INVITATION_MESSAGE);
    }
    if (!email) {
      throw new ForbiddenException(
        'Tài khoản cần có email để chấp nhận lời mời.',
      );
    }

    const tokenHash = this.hashInvitationToken(rawToken);
    const now = new Date();
    const invitation = await this.prisma.groupInvitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        groupId: true,
        email: true,
        acceptedAt: true,
        revokedAt: true,
        expiresAt: true,
        group: {
          select: { id: true, name: true },
        },
      },
    });

    if (
      !invitation ||
      invitation.acceptedAt ||
      invitation.revokedAt ||
      invitation.expiresAt <= now
    ) {
      throw new BadRequestException(INVALID_INVITATION_MESSAGE);
    }
    if (invitation.email !== email.trim().toLowerCase()) {
      throw new ForbiddenException('Hãy đăng nhập bằng email đã nhận lời mời.');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const alreadyMember = await tx.membership.findUnique({
          where: {
            groupId_userId: {
              groupId: invitation.groupId,
              userId,
            },
          },
          select: { userId: true },
        });
        if (alreadyMember) {
          throw new ConflictException('Bạn đã là thành viên của project.');
        }

        const claimed = await tx.groupInvitation.updateMany({
          where: {
            id: invitation.id,
            tokenHash,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { acceptedAt: now },
        });
        if (claimed.count !== 1) {
          throw new BadRequestException(INVALID_INVITATION_MESSAGE);
        }

        const membership = await tx.membership.create({
          data: {
            groupId: invitation.groupId,
            userId,
            role: GroupRole.MEMBER,
          },
          select: { userId: true, role: true, joinedAt: true },
        });

        return {
          message: 'Đã tham gia project.',
          group: invitation.group,
          membership,
        };
      });
    } catch (error) {
      if (isPrismaError(error, 'P2002')) {
        throw new ConflictException('Bạn đã là thành viên của project.');
      }
      throw error;
    }
  }

  changeMemberRole(
    actorId: string,
    groupId: string,
    targetUserId: string,
    role: Exclude<GroupRole, "OWNER">,
  ) {
    return this.projectMembers.changeMemberRole(actorId, groupId, targetUserId, role);
  }

  removeMember(actorId: string, groupId: string, targetUserId: string) {
    return this.projectMembers.removeMember(actorId, groupId, targetUserId);
  }

  leaveProject(userId: string, groupId: string) {
    return this.projectMembers.leaveProject(userId, groupId);
  }

  transferOwnership(
    actorId: string,
    groupId: string,
    newOwnerId: string,
  ) {
    return this.projectMembers.transferOwnership(actorId, groupId, newOwnerId);
  }

  async deleteProject(userId: string, groupId: string) {
    await this.projectMembers.requireRole(userId, groupId, [GroupRole.OWNER]);
    const deleted = await this.prisma.group.deleteMany({
      where: {
        id: groupId,
        memberships: {
          some: { userId, role: GroupRole.OWNER },
        },
      },
    });
    if (deleted.count !== 1) {
      const existingGroup = await this.prisma.group.findUnique({
        where: { id: groupId },
        select: { id: true },
      });
      if (!existingGroup) {
        throw new NotFoundException('Không tìm thấy project.');
      }
      throw new ForbiddenException('Chỉ owner hiện tại mới có thể xóa project.');
    }

    return { message: 'Đã xóa project.' };
  }

  private async getMemberTags(
    tx: Prisma.TransactionClient,
    groupId: string,
    membershipId: string,
  ) {
    const assignments = await tx.groupMembershipTag.findMany({
      where: { groupId, membershipId },
      orderBy: { tag: { name: 'asc' } },
      select: {
        tag: {
          select: { id: true, name: true, color: true },
        },
      },
    });

    return assignments.map(({ tag }) => tag);
  }

  private async authorizeMemberTagChange(
    tx: Prisma.TransactionClient,
    actorId: string,
    groupId: string,
    targetUserId: string,
  ) {
    const group = await tx.group.findUnique({
      where: { id: groupId },
      select: { id: true },
    });
    if (!group) {
      throw new NotFoundException('Không tìm thấy project.');
    }

    const actor = await tx.membership.findUnique({
      where: { groupId_userId: { groupId, userId: actorId } },
      select: { role: true },
    });
    if (!actor) {
      throw new ForbiddenException('Bạn không phải thành viên của project này.');
    }
    if (actor.role !== GroupRole.OWNER) {
      throw new ForbiddenException(
        'Chỉ owner mới có thể quản lý tag thành viên.',
      );
    }

    const target = await tx.membership.findUnique({
      where: { groupId_userId: { groupId, userId: targetUserId } },
      select: { id: true, role: true },
    });
    if (!target) {
      throw new NotFoundException('Không tìm thấy thành viên trong project.');
    }

    return { target };
  }

  private hashInvitationToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
