import {
  Injectable,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { enqueueWelcomeEmail } from '../../../common/mail/mail-outbox.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { OAuthLinkRequiredException } from './oauth-link-required.exception.js';
import type { OAuthProfile, OAuthLinkSession } from './oauth.types.js';

@Injectable()
export class OAuthIdentityService {
  constructor(private readonly prisma: PrismaService) {}

  async withIdentity<T>(
    profile: OAuthProfile,
    session: OAuthLinkSession | undefined,
    complete: (userId: string, tx: Prisma.TransactionClient) => T | Promise<T>,
  ): Promise<T> {
    const provider = profile.provider === 'google' ? 'GOOGLE' : 'GITHUB';
    const identityWhere = {
      provider_providerAccountId: {
        provider,
        providerAccountId: profile.providerAccountId,
      },
    } satisfies Prisma.AuthIdentityWhereUniqueInput;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          if (session) {
            const [active] = await tx.$queryRaw<{ id: string }[]>`
              SELECT id FROM auth_sessions
              WHERE id = ${session.sid}::uuid AND user_id = ${session.id}::uuid
                AND revoked_at IS NULL AND expires_at > clock_timestamp()
              FOR UPDATE
            `;
            if (!active || session.expiresAt <= Date.now()) {
              throw new UnauthorizedException('Phiên liên kết đã hết hạn.');
            }
          }
          const identity = await tx.authIdentity.findUnique({
            where: identityWhere,
            select: { id: true, userId: true },
          });
          if (identity) {
            if (session && identity.userId !== session.id) {
              throw new ConflictException('Tài khoản OAuth đã được liên kết.');
            }
            if (session) return complete(identity.userId, tx);
            await tx.authIdentity.update({
              where: { id: identity.id },
              data: {
                lastLoginAt: new Date(),
                ...(profile.username !== null && {
                  username: profile.username,
                }),
              },
            });
            return complete(identity.userId, tx);
          }

          const existingUser = await tx.user.findUnique({
            where: { email: profile.email },
            select: { id: true },
          });
          if (session) {
            if (existingUser?.id !== session.id) {
              throw new ForbiddenException(
                'Email OAuth phải trùng email TeamflowX.',
              );
            }
          } else if (existingUser) {
            throw new OAuthLinkRequiredException();
          }
          if (existingUser) {
            const linkedProvider = await tx.authIdentity.findUnique({
              where: { userId_provider: { userId: existingUser.id, provider } },
              select: { id: true },
            });
            if (linkedProvider) {
              throw new ConflictException(
                'Tài khoản TeamflowX đã liên kết nhà cung cấp này.',
              );
            }
          }
          const user =
            existingUser ??
            (await tx.user.create({
              data: {
                email: profile.email,
                fullName: profile.fullName,
                avatarUrl: profile.avatarUrl,
              },
              select: { id: true },
            }));

          if (!existingUser) await enqueueWelcomeEmail(tx, user.id);
          await tx.authIdentity.create({
            data: {
              userId: user.id,
              provider,
              providerAccountId: profile.providerAccountId,
              email: profile.email,
              emailVerifiedAt: new Date(),
              username: profile.username,
              lastLoginAt: new Date(),
            },
          });
          return complete(user.id, tx);
        });
      } catch (error) {
        if (!this.isUniqueConstraintError(error) || attempt === 1) throw error;
      }
    }
    throw new UnauthorizedException('OAuth sign-in could not be completed.');
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    );
  }
}
