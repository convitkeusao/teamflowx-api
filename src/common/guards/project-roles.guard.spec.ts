import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, Module } from '@nestjs/common';
import { APP_INTERCEPTOR, NestFactory } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  ActivityAction,
  GroupRole,
  type Prisma,
} from '../../generated/prisma/client.js';
import { ActivityInterceptor } from '../../modules/activity/activity-log.interceptor.js';
import { withActivityTransaction } from '../../modules/activity/activity-transaction.js';
import { ProjectActivitiesController } from '../../modules/activity/activities.controller.js';
import { ActivityService } from '../../modules/activity/activity.service.js';
import { BoardsService } from '../../modules/boards/boards.service.js';
import { BoardTasksController } from '../../modules/tasks/board-tasks.controller.js';
import { TasksController } from '../../modules/tasks/tasks.controller.js';
import { TasksService } from '../../modules/tasks/tasks.service.js';
import { ProjectsController } from '../../modules/projects/projects.controller.js';
import { ProjectsService } from '../../modules/projects/projects.service.js';
import { requestPerformance } from '../http/request-performance.js';
import { ServerTimingInterceptor } from '../http/server-timing.interceptor.js';

test('the same user can write in a Member project and only read in a Viewer project', async (t) => {
  const memberProject = '00000000-0000-4000-8000-000000000001';
  const viewerProject = '00000000-0000-4000-8000-000000000002';
  const memberTask = '00000000-0000-4000-8000-000000000003';
  const viewerTask = '00000000-0000-4000-8000-000000000004';
  const viewerBoard = '00000000-0000-4000-8000-000000000005';
  const userId = '00000000-0000-4000-8000-000000000006';
  const memberBoard = '00000000-0000-4000-8000-000000000007';
  const inaccessibleProject = '00000000-0000-4000-8000-000000000008';
  const writes: string[] = [];
  const journal: Prisma.BoardActivityCreateManyInput[] = [];
  const activityPrisma = {
    $transaction: (work: (tx: unknown) => Promise<unknown>) =>
      work({
        boardActivity: {
          createMany: async ({
            data,
          }: {
            data: Prisma.BoardActivityCreateManyInput[];
          }) => {
            journal.push(...data);
          },
        },
      }),
  } as unknown as PrismaService;

  @Module({
    controllers: [
      ProjectsController,
      TasksController,
      BoardTasksController,
      ProjectActivitiesController,
    ],
    providers: [
      { provide: APP_INTERCEPTOR, useClass: ActivityInterceptor },
      ActivityService,
      { provide: BoardsService, useValue: {} },
      {
        provide: PrismaService,
        useValue: {
          $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
          boardActivity: {
            findMany: async ({
              where,
            }: {
              where: Prisma.BoardActivityWhereInput;
            }) => {
              assert.deepEqual(where.board, {
                groupId: memberProject,
                group: { memberships: { some: { userId } } },
              });
              return journal.map((activity) => ({
                ...activity,
                id: 'activity-id',
                board: { id: memberBoard, name: 'Kanban' },
                actor: { id: userId, fullName: 'Test Member' },
                task: { id: memberTask, title: 'New title' },
                createdAt: new Date('2026-11-24T12:00:00Z'),
              }));
            },
            count: async () => journal.length,
          },
          task: {
            findUnique: ({ where }: { where: { id: string } }) => ({
              column: {
                board: {
                  groupId:
                    where.id === viewerTask ? viewerProject : memberProject,
                },
              },
            }),
          },
          board: {
            findUnique: ({ where }: { where: { id: string } }) => ({
              groupId: where.id === memberBoard ? memberProject : viewerProject,
            }),
          },
          membership: {
            findUnique: ({
              where,
            }: {
              where: { groupId_userId: { groupId: string; userId: string } };
            }) => {
              assert.equal(where.groupId_userId.userId, userId);
              if (where.groupId_userId.groupId === inaccessibleProject)
                return null;
              return {
                role:
                  where.groupId_userId.groupId === viewerProject
                    ? GroupRole.VIEWER
                    : GroupRole.MEMBER,
              };
            },
          },
        },
      },
      {
        provide: ProjectsService,
        useValue: {
          updateProject: (_userId: string, projectId: string) => {
            writes.push(projectId);
            return { id: projectId };
          },
        },
      },
      {
        provide: TasksService,
        useValue: {
          create: (
            actorId: string,
            boardId: string,
            _dto: unknown,
            access: unknown,
          ) => {
            assert.deepEqual(access, { boardId, groupId: memberProject, userId: actorId });
            return { id: memberTask };
          },
          update: (actorId: string, taskId: string, dto: { title: string }) =>
            withActivityTransaction(activityPrisma, async (_tx, record) => {
              record({
                boardId: memberBoard,
                taskId,
                action: ActivityAction.TASK_UPDATED,
              });
              if (dto.title === 'fail') throw new BadRequestException();
              assert.equal(actorId, userId);
              writes.push(taskId);
              return { id: taskId };
            }),
          findOne: (_userId: string, taskId: string) => ({ id: taskId }),
          findAssignedToUser: (actorId: string) => {
            assert.equal(actorId, userId);
            return { items: [{ id: memberTask }, { id: viewerTask }] };
          },
        },
      },
    ],
  })
  class TestModule {}

  const app = await NestFactory.create(TestModule, { logger: false });
  t.after(() => app.close());
  app.use(requestPerformance(1));
  app.useGlobalInterceptors(new ServerTimingInterceptor());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req, { user: { id: userId } });
    next();
  });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;
  const patch = (id: string, title = 'New title') =>
    fetch(`${url}/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });

  const member = await patch(memberTask);
  assert.equal(member.status, 200);
  const failedEdit = await patch(memberTask, 'fail');
  assert.equal(failedEdit.status, 400);
  const viewer = await patch(viewerTask);
  assert.equal(viewer.status, 403);
  const viewerRead = await fetch(`${url}/tasks/${viewerTask}`);
  assert.equal(viewerRead.status, 200);
  const viewerCreate = await fetch(`${url}/boards/${viewerBoard}/tasks`, {
    method: 'POST',
  });
  assert.equal(viewerCreate.status, 403);
  const memberCreate = await fetch(`${url}/boards/${memberBoard}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'New task' }),
  });
  assert.equal(memberCreate.status, 201);
  assert.ok(memberCreate.headers.get('x-request-id'));
  assert.match(memberCreate.headers.get('server-timing') ?? '', /authz_membership;dur=/);
  const viewerUpdate = await fetch(`${url}/projects/${viewerProject}`, {
    method: 'PATCH',
  });
  assert.equal(viewerUpdate.status, 403);
  assert.deepEqual(writes, [memberTask]);
  assert.deepEqual(journal, [
    {
      actorId: userId,
      boardId: memberBoard,
      taskId: memberTask,
      action: ActivityAction.TASK_UPDATED,
    },
  ]);
  const activity = await fetch(`${url}/projects/${memberProject}/activities`);
  assert.equal(activity.status, 200);
  const feed = await activity.json();
  assert.equal(feed.items[0].actor.fullName, 'Test Member');
  assert.equal(feed.items[0].createdAt, '2026-11-24T12:00:00.000Z');
  assert.equal(feed.meta.total, 1);
  const privateActivity = await fetch(
    `${url}/projects/${inaccessibleProject}/activities`,
  );
  assert.equal(privateActivity.status, 403);
  const mine = await fetch(`${url}/tasks/mine`);
  assert.equal(mine.status, 200);
  assert.deepEqual(await mine.json(), {
    items: [{ id: memberTask }, { id: viewerTask }],
  });
});
