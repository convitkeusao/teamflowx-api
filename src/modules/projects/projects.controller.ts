import { RequireProjectWrite } from '../../common/guards/project-roles.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { AcceptProjectInvitationDto } from './dto/accept-project-invitation.dto.js';
import { AssignProjectTagDto } from './dto/assign-project-tag.dto.js';
import { ChangeMemberRoleDto } from './dto/change-member-role.dto.js';
import { CreateProjectDto } from './dto/create-project.dto.js';
import { CreateProjectTagDto } from './dto/create-project-tag.dto.js';
import { UpdateProjectDto } from './dto/update-project.dto.js';
import { InviteProjectMemberDto } from './dto/invite-project-member.dto.js';
import { SendGitHubInvitationDto } from './dto/send-github-invitation.dto.js';
import { SetMemberTagsDto } from './dto/set-member-tags.dto.js';
import { TransferProjectOwnershipDto } from './dto/transfer-project-ownership.dto.js';
import { ProjectsService } from './projects.service.js';
@Controller(['projects', 'groups'])
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}
  @Post()
  createProject(@CurrentUser() currentUser: AuthenticatedUser, @Body() dto: CreateProjectDto) {
    return this.projectsService.createProject(currentUser.id, dto);
  }
  @Get()
  listMyProjects(@CurrentUser() currentUser: AuthenticatedUser) {
    return this.projectsService.listMyProjects(currentUser.id);
  }
  @Post('invitations/accept')
  acceptInvitation(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: AcceptProjectInvitationDto,
  ) {
    return this.projectsService.acceptInvitation(
      currentUser.id,
      currentUser.email,
      dto.token,
    );
  }
  @Get(':projectId')
  getProject(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.projectsService.getProject(currentUser.id, projectId);
  }
  @Get(':projectId/members')
  listMembers(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.projectsService.listMembers(currentUser.id, projectId);
  }
  @Get(':projectId/tags')
  listTags(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.projectsService.listTags(currentUser.id, projectId);
  }
  @RequireProjectWrite()
  @Post(':projectId/tags')
  createTag(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CreateProjectTagDto,
  ) {
    return this.projectsService.createTag(currentUser.id, projectId, dto);
  }
  @RequireProjectWrite()
  @Post(':projectId/members/:userId/tags')
  assignTag(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: AssignProjectTagDto,
  ) {
    return this.projectsService.assignTag(
      currentUser.id,
      projectId,
      userId,
      dto.tagId,
    );
  }
  @RequireProjectWrite()
  @Delete(':projectId/members/:userId/tags/:tagId')
  removeTagFromMember(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('tagId', ParseUUIDPipe) tagId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.projectsService.removeTagFromMember(
      currentUser.id,
      projectId,
      userId,
      tagId,
    );
  }
  @RequireProjectWrite()
  @Put(':projectId/members/:userId/tags')
  setMemberTags(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: SetMemberTagsDto,
  ) {
    return this.projectsService.setMemberTags(
      currentUser.id,
      projectId,
      userId,
      dto.tags,
    );
  }
  @RequireProjectWrite()
  @Patch(':projectId')
  updateProject(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.updateProject(currentUser.id, projectId, dto);
  }
  @RequireProjectWrite()
  @Post(':projectId/invitations')
  createInvitation(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: InviteProjectMemberDto,
  ) {
    return this.projectsService.createInvitation(currentUser.id, projectId, dto.email, dto.githubUsername, dto.githubPermission);
  }

  @RequireProjectWrite()
  @Post(':projectId/invitations/:invitationId/github')
  sendGitHubInvitation(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SendGitHubInvitationDto,
  ) {
    return this.projectsService.sendGitHubInvitation(user.id, projectId, invitationId, dto.ticket);
  }
  @Get(':projectId/invitations')
  listInvitations(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.projectsService.listInvitations(currentUser.id, projectId);
  }
  @RequireProjectWrite()
  @Delete(':projectId/invitations/:invitationId')
  revokeInvitation(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.projectsService.revokeInvitation(
      currentUser.id,
      projectId,
      invitationId,
    );
  }
  @RequireProjectWrite()
  @Patch(':projectId/members/:userId/role')
  changeMemberRole(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: ChangeMemberRoleDto,
  ) {
    return this.projectsService.changeMemberRole(
      currentUser.id,
      projectId,
      userId,
      dto.role,
    );
  }
  @RequireProjectWrite()
  @Delete(':projectId/members/:userId')
  removeMember(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.projectsService.removeMember(currentUser.id, projectId, userId);
  }
  @Post(':projectId/leave')
  leaveProject(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.projectsService.leaveProject(currentUser.id, projectId);
  }
  @RequireProjectWrite()
  @Post(':projectId/transfer-ownership')
  transferOwnership(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: TransferProjectOwnershipDto,
  ) {
    return this.projectsService.transferOwnership(
      currentUser.id,
      projectId,
      dto.newOwnerId,
    );
  }
  @RequireProjectWrite()
  @Delete(':projectId')
  deleteProject(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    return this.projectsService.deleteProject(currentUser.id, projectId);
  }
}
