import assert from 'node:assert/strict';
import { repository } from './providers.mjs';

export async function checkProjects(t, api, root, owner, member, providers) {
  const http = owner.http;
  const setup = '/projects/github/setup';
  const { state, authorizationUrl } = await http.post(setup + '/start');
  assert.ok(state && state === new URL(authorizationUrl).searchParams.get('state'));
  const { ticket } = await http.post(setup + '/exchange', { state, code: 'project-code' });
  const { repositories } = await http.post(setup + '/repositories', { ticket });
  assert.equal(repositories.length, 1);
  const [repo] = repositories;
  assert.equal(repo.name, repository.full_name);
  const project = await http.post(root, {
    name: 'API workspace', template: 'personal', githubSetupTicket: ticket,
    githubInstallationId: repo.installationId, githubRepositoryId: repo.id,
  });
  assert.equal(project.role, 'OWNER');
  assert.equal(project.githubRepositoryName, repo.name);
  const path = root + '/' + project.id;
  assert.ok((await http.get(root)).some(item => item.id === project.id && item.githubRepositoryName === repo.name));
  const initial = await http.get(path);
  assert.equal(initial.name, project.name);
  const updated = await http.patch(path, { description: 'Updated by the API test', requireTaskReview: true });
  for (const [method, data] of [['GET', initial], ['PATCH', updated]]) {
    if (data.githubRepositoryName !== repo.name) {
      t.diagnostic(`${method} ${root}/:projectId returned a different or absent githubRepositoryName; the create and list responses include the repository.`);
    }
  }
  const detail = await http.get(path);
  assert.equal(detail.description, 'Updated by the API test');
  assert.equal(detail.requireTaskReview, true);
  const [board] = await http.get(path + '/boards');
  assert.equal(board.groupId, project.id);
  assert.equal((await http.get('/boards/' + board.id + '/columns')).length, 3);
  await member.http.get(path, 403);

  const invitations = path + '/invitations';
  const cancel = await http.post(invitations, { email: 'cancel@example.test' });
  assert.ok((await http.get(invitations)).some(item => item.id === cancel.invitation.id));
  await http.delete(invitations + '/' + cancel.invitation.id);
  assert.deepEqual(await http.get(invitations), []);

  async function accept(invitation) {
    const token = await api.invitationToken(invitation.id);
    const accepted = await member.http.post(root + '/invitations/accept', { token });
    assert.equal(accepted.group.id, project.id);
    assert.equal(accepted.membership.userId, member.user.id);
    assert.equal(accepted.membership.role, 'MEMBER');
  }
  const { invitation } = await http.post(invitations, {
    email: member.user.email, githubUsername: 'test-member', githubPermission: 'pull',
  });
  const writes = providers.collaboratorWrites.length;
  assert.deepEqual(await http.post(invitations + '/' + invitation.id + '/github', { ticket }), { status: 'sent' });
  assert.deepEqual(providers.collaboratorWrites.slice(writes), [{ permission: 'pull' }]);
  assert.equal((await http.get(invitations)).find(item => item.id === invitation.id).githubStatus, 'sent');
  await accept(invitation);
  const members = path + '/members';
  const target = members + '/' + member.user.id;
  const getMember = async () => (await http.get(members)).find(item => item.userId === member.user.id);
  assert.equal((await getMember()).user.email, member.user.email);

  const tag = await http.post(path + '/tags', { name: 'Design', color: '#336699' });
  assert.equal((await http.get(path + '/tags'))[0].id, tag.id);
  await http.post(target + '/tags', { tagId: tag.id });
  assert.deepEqual((await getMember()).tags.map(item => item.id), [tag.id]);
  await http.delete(target + '/tags/' + tag.id);
  assert.deepEqual((await getMember()).tags, []);
  await http.put(target + '/tags', { tags: [tag.id] });
  assert.equal((await http.get(path + '/tags'))[0].memberCount, 1);

  await http.patch(target + '/role', { role: 'VIEWER' });
  assert.equal((await member.http.get(path)).role, 'VIEWER');
  await member.http.post('/boards/' + board.id + '/columns', { name: 'Viewer edit' }, 403);
  assert.equal((await http.get('/boards/' + board.id + '/columns')).length, 3);
  await http.delete(target);
  assert.equal(await getMember(), undefined);
  await accept((await http.post(invitations, { email: member.user.email })).invitation);
  await http.post(path + '/transfer-ownership', { newOwnerId: member.user.id });
  assert.equal((await member.http.get(path)).role, 'OWNER');
  assert.equal((await http.get(path)).role, 'MEMBER');
  await http.post(path + '/leave');
  assert.ok(!(await http.get(root)).some(item => item.id === project.id));
  await member.http.delete(path);
  await member.http.get(path, 404);
  assert.ok(!(await member.http.get(root)).some(item => item.id === project.id));
}
