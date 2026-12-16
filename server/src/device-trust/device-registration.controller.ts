import {
  BadRequestException,
  Body,
  Param,
  ParseIntPipe,
  Controller,
  Get,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DeviceTrustErrorCode } from '@gps-attendance/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { RegisterDeviceDto } from '../check-in/attendance-check-in.dto';
import {
  ChallengeService,
  CHALLENGE_TTL_SEC,
} from '../check-in/signals/challenge.service';
import { CreateDeviceRequestDto } from './dto/device-trust.dto';
import { DeviceTrustService } from './device-trust.service';
import { verifyDeviceProof } from './device-proof';

@ApiTags('device-trust')
@ApiBearerAuth()
@Controller('v0/devices')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('participant')
export class DeviceRegistrationController {
  constructor(
    private readonly devices: DeviceTrustService,
    private readonly challenges: ChallengeService,
  ) {}

  @Post('challenge')
  async challenge(@CurrentUser() { userId }: AuthenticatedUser) {
    return {
      userId,
      nonce: await this.challenges.issue(userId, 'register'),
      expiresInSec: CHALLENGE_TTL_SEC,
    };
  }

  @Get('me')
  mine(@CurrentUser() { userId }: AuthenticatedUser) {
    return this.devices.mine(userId);
  }

  @Get('requests')
  requests(@CurrentUser() { userId }: AuthenticatedUser) {
    return this.devices.requests(userId);
  }

  @Post('requests')
  async submit(
    @CurrentUser() { userId }: AuthenticatedUser,
    @Body() dto: CreateDeviceRequestDto,
  ) {
    const key = await this.proof(userId, dto);
    return this.devices.submit(
      userId,
      key,
      dto.device,
      dto.reason,
      dto.previousId,
    );
  }

  @Post('requests/:id/cancel')
  cancel(
    @CurrentUser() { userId }: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.devices.decide(id, userId, 'CANCELLED');
  }

  private async proof(
    userId: number,
    { device, integrity }: RegisterDeviceDto,
  ) {
    if (await this.challenges.consume(integrity.nonce, userId, 'register')) {
      const key = verifyDeviceProof(userId, device, integrity);
      if (key) return key;
    }
    throw new BadRequestException({
      code: DeviceTrustErrorCode.INVALID_PROOF,
      message: 'Không xác minh được khóa thiết bị',
    });
  }

  @Post('register')
  async register(
    @CurrentUser() { userId }: AuthenticatedUser,
    @Body() { device, integrity }: RegisterDeviceDto,
  ) {
    const key = await this.proof(userId, { device, integrity });
    const registered = await this.devices.register(userId, device, key);
    if (registered) {
      return {
        id: registered.id,
        approved: registered.approved,
        trustStatus: registered.trustStatus,
        fingerprint: key.fingerprint,
        ownedByOther: 'ownedByOther' in registered && registered.ownedByOther,
      };
    }
    throw new BadRequestException({
      code: DeviceTrustErrorCode.INVALID_PROOF,
      message: 'Không xác minh được khóa thiết bị',
    });
  }
}
