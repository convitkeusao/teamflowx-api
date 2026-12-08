import { PaginationDto } from '../../../../common/http/pagination.js';

export class ListMyTasksDto extends PaginationDto {
  override limit = 25;
}
