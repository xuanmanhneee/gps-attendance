import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { ReviewDeviceTrustDelegationRequestDto } from './dto/review-device-trust-delegation-request.dto';
import { DeviceTrustDelegationRequestService } from './device-trust-delegation-request.service';

@ApiTags('admin-device-trust-delegation-requests')
@ApiBearerAuth()
@Controller('v0/admin/device-trust-delegation-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AdminDeviceTrustDelegationRequestController {
  constructor(
    private readonly delegationRequestService: DeviceTrustDelegationRequestService,
  ) {}

  @ApiOperation({ summary: 'List pending section delegation requests' })
  @Get()
  async listPending() {
    return {
      success: true,
      data: await this.delegationRequestService.listPending(),
    };
  }

  @ApiOperation({ summary: 'Approve or reject a section delegation request' })
  @Post(':requestId/review')
  async review(
    @Param('requestId', ParseIntPipe) requestId: number,
    @Body() dto: ReviewDeviceTrustDelegationRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return {
      success: true,
      data: await this.delegationRequestService.review(
        requestId,
        user.userId,
        dto.action,
        dto.note,
      ),
    };
  }
}
