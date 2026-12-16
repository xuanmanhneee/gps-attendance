import {
  IsString,
  Matches,
  MaxLength,
  IsBoolean,
  IsNumber,
  Min,
  Max,
} from 'class-validator';
export class PlaceDto {
  @IsString() @Matches(/\S/) @MaxLength(150) name!: string;
  @IsString() @MaxLength(500) address!: string;
  @IsString() @MaxLength(1000) notes!: string;
  @IsBoolean() active!: boolean;
  @IsNumber() @Min(-90) @Max(90) latitude!: number;
  @IsNumber() @Min(-180) @Max(180) longitude!: number;
  @IsNumber() @Min(0.01) @Max(999999.99) radius!: number;
}
