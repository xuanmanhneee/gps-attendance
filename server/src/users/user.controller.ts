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
  UseGuards,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  UserFilterCriteria,
  UserProfileResponse,
} from '@gps-attendance/shared';
import { ApiBearerAuth } from '@nestjs/swagger';
import { UserFilterService } from './user-filter.service';
import { UserFilterDto } from './dto/user-filter.dto';

@ApiBearerAuth()
@Controller('v0/users')
export class UserController {
  constructor(
    private readonly usersService: UsersService,
    private readonly userFilterService: UserFilterService,
  ) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'organizer')
  @Get()
  async findAll() {
    return this.usersService.findAll();
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me')
  async updateMe(
    @Req() req: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: UpdateMyProfileDto,
  ): Promise<UserProfileResponse> {
    const { code, role, fullname } = await this.usersService.updateName(
      req.user.userId,
      dto.fullname.trim(),
    );
    return { code, role, fullname };
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  async getMe(@Req() req: AuthenticatedRequest): Promise<UserProfileResponse> {
    const user = await this.usersService.findById(req.user.userId);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return {
      code: user.code,
      role: user.role,
      fullname: user?.fullname,
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Patch(':id/unit/:unitId')
  assignUnit(
    @Param('id', ParseIntPipe) id: number,
    @Param('unitId', ParseIntPipe) unitId: number,
  ) {
    return this.usersService.assignUnit(id, unitId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'organizer')
  @Get(':id')
  async findById(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.findById(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'organizer')
  @Post('test-filter')
  async testFilter(@Body() criteria: UserFilterDto) {
    return this.userFilterService.resolveUserIds(criteria);
  }
}
