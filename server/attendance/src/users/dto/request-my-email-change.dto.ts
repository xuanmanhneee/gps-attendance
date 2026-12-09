import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, MaxLength } from 'class-validator';

export class RequestMyEmailChangeDto {
  @ApiProperty({ example: 'an.nguyen@example.edu.vn' })
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
