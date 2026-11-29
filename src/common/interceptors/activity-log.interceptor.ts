import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import type { AuthenticatedUser } from '../../modules/auth/strategies/jwt.strategy.js';
import { ActivityAction } from '../../generated/prisma/client.js';
import { activityWriter } from '../../modules/activity/activity-transaction.js';

@Injectable()
export class ActivityInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle();
    const { user, method } = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser; method: string }>();
    if (!user || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(method))
      return next.handle();

    return new Observable((subscriber) =>
      activityWriter.run(
        async (tx, events) => {
          await tx.boardActivity.createMany({
            data: events.map(({ boardId, taskId, action, metadata }) => ({
              boardId,
              actorId: user.id,
              // Deleted tasks have no remaining FK target. Their title is in metadata.
              taskId:
                action === ActivityAction.TASK_DELETED
                  ? null
                  : (taskId ?? null),
              action,
              ...(metadata === undefined ? {} : { metadata }),
            })),
          });
        },
        () => next.handle().subscribe(subscriber),
      ),
    );
  }
}
