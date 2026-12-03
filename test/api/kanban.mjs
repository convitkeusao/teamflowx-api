import assert from 'node:assert/strict';

// One JPEG pixel, exercising the same upload format as the board client.
const jpeg = 'data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQj/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCewFIh3//Z';
const ids = items => items.map(item => item.id);

export async function blankBoard(http) {
  const project = await http.post('/projects', { name: 'Kanban test', template: 'blank' });
  const [board] = await http.get('/projects/' + project.id + '/boards');
  assert.equal(board.groupId, project.id);
  return { board, path: '/boards/' + board.id, projectPath: '/projects/' + project.id };
}

async function checkComments(http, task) {
  const path = '/tasks/' + task.id + '/comments';
  const comment = await http.post(path, { content: 'First comment' });
  assert.equal(comment.taskId, task.id);
  const commentPath = '/comments/' + comment.id;
  await http.patch(commentPath, { content: 'Updated comment' });
  const { items, meta } = await http.get(path + '?page=1&limit=1');
  assert.equal(meta.total, 1);
  assert.equal(items[0].content, 'Updated comment');
  assert.equal(items[0].author.id, task.createdBy);
  await http.delete(commentPath);
  assert.deepEqual((await http.get(path)).items, []);
}

async function checkChecklist(http, task) {
  const path = '/tasks/' + task.id + '/checklist';
  const first = await http.post(path, { content: 'Implement' });
  const second = await http.post(path, { content: 'Verify' });
  await http.patch(path + '/reorder', { itemIds: [second.id, first.id] });
  await http.patch('/checklist/' + second.id, { content: 'Verified', isCompleted: true });
  const list = await http.get(path);
  assert.deepEqual(ids(list.items), [second.id, first.id]);
  assert.equal(list.items[0].content, 'Verified');
  assert.equal(list.progress, 50);
  assert.equal((await http.get('/tasks/' + task.id)).checklistProgress.completedItems, 1);
  await http.delete('/checklist/' + first.id);
  assert.equal((await http.get(path)).progress, 100);
}

export async function checkKanban(owner) {
  const { http, user } = owner;
  const { board, path, projectPath } = await blankBoard(http);
  await http.patch(path, { name: 'Delivery', description: 'Board details' });
  assert.equal((await http.get(path)).description, 'Board details');
  const columns = path + '/columns';
  const todo = await http.post(columns, { name: 'To do' });
  const doing = await http.post(columns, { name: 'Doing' });
  await http.patch(columns + '/' + doing.id, { name: 'In progress', status: 'progress' });
  await http.patch(columns + '/order', { columnIds: [doing.id, todo.id] });
  const ordered = await http.get(columns);
  assert.deepEqual(ids(ordered), [doing.id, todo.id]);
  assert.equal(ordered[0].name, 'In progress');

  const tasks = path + '/tasks';
  const dueDate = new Date(Date.now() + 3_600_000).toISOString();
  await http.post(tasks, { columnId: todo.id, title: '' }, 400);
  const task = await http.post(tasks, { columnId: todo.id, title: 'Ship API', priority: 'HIGH', assigneeId: user.id, dueDate });
  assert.ok(Number.isInteger(task.taskNumber));
  const taskPath = '/tasks/' + task.id;
  await http.patch(taskPath, { title: 'Ship release', githubPullRequestUrl: 'https://github.com/test-org/kanban/pull/8' });
  await http.patch(taskPath + '/cover', { cover: jpeg });
  const detail = await http.get(taskPath);
  assert.equal(detail.title, 'Ship release');
  assert.equal(detail.cover, jpeg);
  assert.equal(detail.assignee.id, user.id);
  assert.equal((await http.get(taskPath + '/github')).title, 'Test pull request');
  assert.ok((await http.get('/tasks/mine')).items.some(item => item.id === task.id));
  assert.equal((await http.get('/tasks/mine/due-soon')).count, 1);

  const label = await http.post(path + '/labels', { name: 'Priority', color: '#336699' });
  await http.patch('/labels/' + label.id, { name: 'Release' });
  assert.equal((await http.get(path + '/labels'))[0].name, 'Release');
  await http.put(taskPath + '/labels', { labelIds: [label.id] });
  const filtered = await http.get(tasks + '?' + new URLSearchParams({
    search: 'release', priority: 'HIGH', labelId: label.id, columnId: todo.id, limit: 1,
  }));
  assert.equal(filtered.meta.total, 1);
  assert.deepEqual(ids(filtered.items.flatMap(column => column.tasks)), [task.id]);
  assert.equal(filtered.items.flatMap(column => column.tasks)[0].coverThumbnail, jpeg);
  await http.delete(taskPath + '/labels/' + label.id);
  assert.deepEqual((await http.get(taskPath)).labels, []);
  await http.delete('/labels/' + label.id);
  assert.deepEqual(await http.get(path + '/labels'), []);

  const divider = await http.post(columns + '/' + todo.id + '/dividers', { afterTaskId: task.id });
  assert.equal(divider.afterTaskId, task.id);
  await http.patch(columns + '/' + todo.id + '/dividers/' + divider.id, { destinationColumnId: doing.id, afterTaskId: null });
  const lane = async id => (await http.get(tasks)).items.find(column => column.id === id);
  assert.deepEqual(ids((await lane(doing.id)).dividers), [divider.id]);
  await http.delete(columns + '/' + doing.id + '/dividers/' + divider.id);
  assert.deepEqual((await lane(doing.id)).dividers, []);
  await http.patch(taskPath + '/move', { destinationColumnId: doing.id, position: 0 });
  assert.deepEqual(ids((await lane(doing.id)).tasks), [task.id]);
  assert.deepEqual((await lane(todo.id)).tasks, []);

  await checkComments(http, task);
  await checkChecklist(http, task);
  for (const resource of [projectPath, path, taskPath]) {
    const { items } = await http.get(resource + '/activities?action=TASK_MOVED');
    assert.equal(items.length, 1);
    assert.equal(items[0].taskId, task.id);
    assert.equal(items[0].boardId, board.id);
    assert.equal(items[0].actor.id, user.id);
  }

  await http.delete(taskPath, undefined, 409);
  assert.ok((await http.patch(taskPath + '/archive')).archivedAt);
  assert.deepEqual((await lane(doing.id)).tasks, []);
  assert.deepEqual(ids((await http.get(tasks + '/archived?search=release')).items), [task.id]);
  assert.equal((await http.patch(taskPath + '/restore')).archivedAt, null);
  assert.deepEqual(ids((await lane(doing.id)).tasks), [task.id]);
  await http.patch(taskPath + '/archive');
  await http.delete(taskPath);
  await http.get(taskPath, 404);
  assert.deepEqual((await http.get(tasks + '/archived')).items, []);
  await http.delete(columns + '/' + todo.id);
  assert.deepEqual(ids(await http.get(columns)), [doing.id]);
  await http.delete(path);
  await http.get(path, 404);
  assert.deepEqual(await http.get(projectPath + '/boards'), []);
  await http.delete(projectPath);
}
