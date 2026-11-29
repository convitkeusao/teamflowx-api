import { IsBoolean, IsIn, IsOptional, IsString, Length, Matches, ValidateIf } from 'class-validator';
import type { KanbanTemplate } from '../../../common/types/api-contracts.js';
import { kanbanTemplates } from '../../boards/kanban-templates.js';
import { ProjectNameDto } from './project-name.dto.js';

export class CreateProjectDto extends ProjectNameDto {
  @IsOptional()
  @IsBoolean()
  blank?: boolean;

  @ValidateIf((_project, value) => value !== undefined)
  @IsIn(Object.keys(kanbanTemplates))
  template?: KanbanTemplate;

  @IsOptional()
  @IsString()
  @Length(1, 4096)
  @Matches(/^[A-Za-z0-9_-]+$/)
  githubSetupTicket?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d{0,19}$/)
  githubInstallationId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d{0,19}$/)
  githubRepositoryId?: string;
}
