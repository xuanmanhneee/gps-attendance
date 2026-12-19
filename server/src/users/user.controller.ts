import { Require } from '../permissions/policy';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request';
import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Patch,
  ValidationPipe,
  Req,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { PermissionProfile } from '@gps-attendance/shared';
import { ApiBearerAuth } from '@nestjs/swagger';
import { UserFilterService } from './user-filter.service';
import { UserFilterDto } from './dto/user-filter.dto';

@ApiBearerAuth()
@Controller('v2/users')
export class UserController {
  constructor(
    private readonly usersService: UsersService,
    private readonly userFilterService: UserFilterService,
  ) {}

  @Require('user.list')
  @Get()
  async findAll() {
    return this.usersService.findAll();
  }

  @Require('user.update')
  @Patch('me')
  async updateMe(
    @Req() req: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: UpdateMyProfileDto,
  ): Promise<PermissionProfile> {
    const { code, fullname } = await this.usersService.updateName(
      req.user.userId,
      dto.fullname.trim(),
    );
    return {
      code,
      fullname,
      permissions: [...new Set(req.user.grants?.map((g) => g.permission))],
    };
  }

  @Require('user.read')
  @Get('me')
  async getMe(@Req() req: AuthenticatedRequest): Promise<PermissionProfile> {
    const user = await this.usersService.findById(req.user.userId);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      code: user.code,
      permissions: [...new Set(req.user.grants?.map((g) => g.permission))],
      fullname: user?.fullname,
    };
  }

  @Require('user.assignUnit')
  @Patch(':id/unit/:unitId')
  assignUnit(
    @Param('id', ParseIntPipe) id: number,
    @Param('unitId', ParseIntPipe) unitId: number,
  ) {
    return this.usersService.assignUnit(id, unitId);
  }

  @Require('user.read')
  @Get(':id')
  async findById(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.findById(id);
  }

  @Require('roster.preview')
  @Post('test-filter')
  async testFilter(@Body() criteria: UserFilterDto) {
    return this.userFilterService.preview(criteria);
  }
}
