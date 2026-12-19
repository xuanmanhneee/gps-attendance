import {
  validGrants,
  type PermissionGrant,
  type GrantChange,
} from '@gps-attendance/shared';
import { ApiOperation, ApiTags, ApiOkResponse } from '@nestjs/swagger';
import { track } from '../audit-log/request-activity';
import {
  Body,
  BadRequestException,
  Controller,
  UsePipes,
  ValidationPipe,
  Get,
  Post,
  Put,
  Param,
  Query,
  Inject,
  HttpCode,
} from '@nestjs/common';
import { Integration } from './access';
import { IntegrationService } from './integration.service';
import {
  INTEGRATION_REPOSITORY,
  type IntegrationRepository,
} from './integration.repository';
import {
  SyncIntegrationUsersDto,
  SyncIntegrationTagsDto,
  SyncIntegrationUnitsDto,
  IntegrationAnalyticsDto,
  CreateIntegrationSessionDto,
} from './dto/integration.dto';
import { SessionQueryService } from '../sessions/session-query.service';
import { MySessionsDto } from '../sessions/dto/session-query.dto';
import { CheckInService } from '../check-in/check-in.service';
import {
  CheckInChallengeRequestDto,
  CheckInRequestDto,
} from '../check-in/check-in.dto';
import { authorize } from '../permissions/policy';
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
@Controller('v2/integration')
export class IntegrationController {
  constructor(
    @Inject(INTEGRATION_REPOSITORY)
    private readonly repo: IntegrationRepository,
    private readonly service: IntegrationService,
    private readonly sessionQuery: SessionQueryService,
    private readonly checks: CheckInService,
  ) {}
  @Put('units') @Integration('integration.units.sync') syncUnits(
    @Body() dto: SyncIntegrationUnitsDto,
  ) {
    return this.repo.syncUnits(dto.units);
  }
  @Put('users') @Integration('integration.users.sync') syncUsers(
    @Body() dto: SyncIntegrationUsersDto,
  ) {
    return this.repo.syncUsers(dto.users);
  }
  @Get('users/:code/permissions')
  @Integration('integration.permissions.read')
  permissions(@Param('code') code: string) {
    return this.repo.permissions(code);
  }
  @Put('users/:code/permissions')
  @Integration('integration.permissions.write')
  updatePermissions(
    @Param('code') code: string,
    @Body() body: { mode: GrantChange; grants: PermissionGrant[] },
  ) {
    if (
      !body ||
      Object.keys(body).length !== 2 ||
      !['replace', 'grant', 'revoke'].includes(body.mode) ||
      !validGrants(body.grants)
    )
      throw new BadRequestException();
    return this.repo.permissions(code, body);
  }
  @Put('tags') @Integration('integration.tags.sync') syncTags(
    @Body() dto: SyncIntegrationTagsDto,
  ) {
    return this.repo.syncTags(dto.tags);
  }
  @Post('analytics/query') @HttpCode(200) @Integration('analytics.read') query(
    @Body() dto: IntegrationAnalyticsDto,
  ) {
    return this.service.report(dto);
  }
  @Post('sessions') @Integration('session.create') createSession(
    @Body() dto: CreateIntegrationSessionDto,
  ) {
    return this.service.create(dto);
  }
  @Get('sessions/:externalId') @Integration('session.read') getSession(
    @Param('externalId') id: string,
  ) {
    return this.service.read(id, 'session.read');
  }
  @Get('sessions/:externalId/records') @Integration('record.read') getRecords(
    @Param('externalId') id: string,
  ) {
    return this.service.read(id, 'record.read');
  }
  @Post('sessions/:externalId/cancel')
  @Integration('session.cancel')
  cancelSession(@Param('externalId') id: string) {
    return this.service.cancel(id);
  }
  @ApiTags('IntegrationMobile')
  @ApiOperation({ operationId: 'IntegrationMobileController_getProfile' })
  @ApiOkResponse({ schema: { type: 'object' } })
  @Get('mobile/users/me')
  @Integration('user.read')
  async profile() {
    const user = authorize('user.read', undefined, 'own');
    return {
      ...(await this.repo.person()),
      permissions: [...new Set(user.grants!.map((g) => g.permission))],
    };
  }
  @ApiTags('IntegrationMobile')
  @ApiOperation({ operationId: 'IntegrationMobileController_getSessions' })
  @Get('mobile/attendance-sessions/me')
  @Integration('session.mine')
  mine(@Query() query: MySessionsDto) {
    return this.sessionQuery.getMySessions(
      authorize('session.mine').userId,
      query,
    );
  }
  @ApiTags('IntegrationMobile')
  @ApiOperation({ operationId: 'IntegrationMobileController_challenge' })
  @Post('mobile/attendance/challenge')
  @Integration('attendance.checkin')
  challenge(@Body() dto: CheckInChallengeRequestDto) {
    return this.checks.issueChallenge(
      dto.sessionId,
      authorize('attendance.checkin').userId,
    );
  }
  @ApiTags('IntegrationMobile')
  @ApiOperation({ operationId: 'IntegrationMobileController_checkIn' })
  @Post('mobile/attendance/check-in')
  @Integration('attendance.checkin')
  async check(@Body() dto: CheckInRequestDto) {
    const { userId } = authorize('attendance.checkin');
    track({ userId, sessionId: dto.sessionId });
    const result = await this.checks.checkIn(dto, userId, true);
    track({
      result: result.status,
      reasons: 'reasons' in result ? result.reasons : undefined,
    });
    return result;
  }
}
