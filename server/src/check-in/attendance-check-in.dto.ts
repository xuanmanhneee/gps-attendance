import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsNotEmpty,
  Max,
  MaxLength,
  Matches,
  IsObject,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

import {
  CheckInRequest,
  CheckInChallengeRequest,
  Location,
  Device,
  DeviceIntegrity,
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
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({
    description: 'Kinh độ (decimal degrees)',
    example: 108.4583,
  })
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @ApiProperty({
    description: 'Độ chính xác GPS, đơn vị mét',
    example: 10,
  })
  @IsNumber()
  @Min(0)
  accuracy!: number;

  @ApiProperty({
    description: 'Thời điểm lấy vị trí, epoch milliseconds',
    example: 1755345600000,
  })
  // ExpoLocation có máy trả timestamp độ phân giải cao (có phần thập phân,
  // ví dụ 1728656592123.456). Epoch ms luôn là số nguyên nên làm tròn ngay ở
  // tầng transform — `@IsInt()` bên dưới vẫn đảm bảo giá trị cuối là int,
  // thay vì trả 400 khó hiểu cho client.
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'number' ? Math.round(value) : value,
  )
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
  @Matches(/^\S(?:.*\S)?$/)
  @MaxLength(255)
  deviceId!: string;

  @ApiProperty({
    description: 'Nền tảng thiết bị',
    enum: ['android', 'ios', 'web'],
    example: 'android',
  })
  // 'web' chỉ xuất hiện khi chạy app mobile trên Expo Web để dev/test, không
  // phải nền tảng thật của domain Device. Quy về 'android' ngay ở transform để
  // property vẫn khớp type `Device['platform']` (server không dùng field này để
  // quyết định nghiệp vụ, chỉ deviceId là được dùng).
  @Transform(({ value }: { value: unknown }) =>
    value === 'web' ? 'android' : value,
  )
  @IsIn(['android', 'ios'])
  platform!: 'android' | 'ios';

  @ApiProperty({
    description: 'Tên model thiết bị',
    example: 'Pixel 8',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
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

  @ApiProperty()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{32}$/)
  nonce!: string;

  @ApiProperty({ description: 'SPKI P-256 dạng base64' })
  @IsString()
  @MaxLength(124)
  publicKey!: string;

  @ApiProperty({ description: 'Chữ ký SHA256withECDSA dạng DER base64' })
  @IsString()
  @MaxLength(96)
  signature!: string;
}

export class RegisterDeviceDto {
  @ApiProperty({
    type: DeviceDto,
  })
  @ValidateNested()
  @IsObject()
  @Type(() => DeviceDto)
  device!: DeviceDto;

  @ApiProperty({
    type: DeviceIntegrityDto,
  })
  @ValidateNested()
  @IsObject()
  @Type(() => DeviceIntegrityDto)
  integrity!: DeviceIntegrityDto;
}

export class CheckInChallengeRequestDto implements CheckInChallengeRequest {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  sessionId!: number;
}

export class CheckInRequestDto
  extends RegisterDeviceDto
  implements CheckInRequest
{
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  sessionId!: number;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  qrToken?: string;

  @IsOptional()
  @IsBoolean()
  requestReview?: boolean;

  @ApiProperty({ type: LocationDto })
  @IsObject()
  @ValidateNested()
  @Type(() => LocationDto)
  location!: LocationDto;
}
