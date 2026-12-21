import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class UpdateSectionDeviceTrustDelegationDto {
  @ApiProperty()
  @IsBoolean()
  allowOrganizerDeviceTrust!: boolean;
}
