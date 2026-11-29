import { IsUUID } from 'class-validator';

export class TransferProjectOwnershipDto {
  @IsUUID()
  newOwnerId: string;
}
