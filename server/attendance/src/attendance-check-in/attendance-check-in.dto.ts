import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsNotEmpty,
  MaxLength,
  IsLatitude,
  IsLongitude,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

import {
  CheckInRequest,
  Location,
  Device,
  DeviceIntegrity,
  AppAttestRegistrationRequest,
} from '@gps-attendance/shared';

// -----------------------------------------------------------------------------
// Location
// -----------------------------------------------------------------------------

export class LocationDto implements Location {
  @ApiProperty({
    description: 'Vĩ độ (decimal degrees)',
    example: 11.9404,
  })
  @IsNumber()
  @IsLatitude()
  latitude!: number;

  @ApiProperty({
    description: 'Kinh độ (decimal degrees)',
    example: 108.4583,
  })
  @IsNumber()
  @IsLongitude()
  longitude!: number;

  @ApiProperty({
    description: 'Độ chính xác GPS, đơn vị mét (sai số, không phải khoảng cách)',
    example: 10,
  })
  @IsNumber()
  @Min(0)
  @Max(100)
  accuracy!: number;

  @ApiProperty({
    description: 'Thời điểm lấy vị trí, epoch milliseconds',
    example: 1755345600000,
  })
  @IsInt()
  @Min(0)
  timestamp!: number;

  @ApiProperty({
    description: 'Vị trí có được đánh dấu là mock bởi hệ điều hành',
    example: false,
  })
  @IsBoolean()
  isMockLocation!: boolean;
}

// -----------------------------------------------------------------------------
// Device
// -----------------------------------------------------------------------------

export class DeviceDto implements Device {
  @ApiProperty({
    description: 'Installation ID do app tự sinh và lưu trên thiết bị',
    example: 'device-installation-123',
  })
  @IsString()
  @IsNotEmpty()
  deviceId!: string;

  @ApiProperty({
    description: 'Nền tảng thiết bị',
    enum: ['android', 'ios'],
    example: 'android',
  })
  @IsIn(['android', 'ios'])
  platform!: 'android' | 'ios';

  @ApiProperty({
    description: 'Tên model thiết bị',
    example: 'Pixel 8',
  })
  @IsString()
  @IsNotEmpty()
  model!: string;
}

// -----------------------------------------------------------------------------
// Device integrity
// -----------------------------------------------------------------------------

export class DeviceIntegrityDto implements DeviceIntegrity {
  @ApiProperty({
    description: 'Play Integrity (Android) / App Attest (iOS) token',
    nullable: true,
    example: null,
  })
  @IsString()
  @IsOptional()
  integrityToken!: string | null;

  @ApiProperty({
    description: 'Nonce cấp bởi server, được gắn vào token attestation',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  nonce?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  appAttestKeyId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32768)
  appAttestObject?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32768)
  appAttestAssertion?: string | null;
}

export class DeviceAttestationChallengeRequestDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  sessionId!: number;

  @ApiProperty({ example: 'install-identifier' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  deviceId!: string;
}

export class AppAttestRegistrationDto implements AppAttestRegistrationRequest {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  sessionId!: number;

  @ApiProperty({ example: 'install-identifier' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  deviceId!: string;

  @ApiProperty({ example: 'iPhone 16' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  model!: string;

  @ApiProperty({ description: 'Base64 App Attest key identifier' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  keyId!: string;

  @ApiProperty({ description: 'Base64-encoded Apple attestationObject' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32768)
  attestationObject!: string;

  @ApiProperty({ description: 'Nonce returned by the challenge endpoint' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  nonce!: string;
}

// -----------------------------------------------------------------------------
// Check-in
// -----------------------------------------------------------------------------

export class CheckInRequestDto implements CheckInRequest {
  @ApiProperty({
    description: 'Phiên điểm danh',
    example: 1,
  })
  @IsInt()
  sessionId!: number;

  @ApiProperty({ required: false, maxLength: 2048 })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  qrToken?: string;

  @ApiProperty({
    type: LocationDto,
  })
  @ValidateNested()
  @Type(() => LocationDto)
  location!: LocationDto;

  @ApiProperty({
    type: DeviceDto,
  })
  @ValidateNested()
  @Type(() => DeviceDto)
  device!: DeviceDto;

  @ApiProperty({
    type: DeviceIntegrityDto,
  })
  @ValidateNested()
  @Type(() => DeviceIntegrityDto)
  integrity!: DeviceIntegrityDto;

}
