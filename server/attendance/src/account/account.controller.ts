// src/account/account.controller.ts
import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Patch,
  ParseIntPipe,
  NotFoundException,
  ConflictException,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';

import { AccountService } from './account.service';
import { CreateAccountWithUserDto } from './dto/create-account-with-user.dto';
import type { Account, AccountWithUser } from './account.model';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { ApiResponse } from '@gps-attendance/shared';
import { AccountErrorCode } from '@gps-attendance/shared';
import { JwtAuthGuard } from '#auth/guards/jwt-auth.guard';
import { RolesGuard } from '#auth/guards/roles.guard';
import { Roles } from '#auth/decorators/roles.decorator';
import { CurrentUser } from '#auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '#auth/types/authenticated-user.type';
import { UpdateAccountStatusDto } from './dto/update-account-status.dto';
import { UpdateManagedAccountDto } from './dto/update-managed-account.dto';

// Response trả ra ngoài KHÔNG bao giờ chứa passwordHash
type SafeAccount = Omit<Account, 'passwordHash' | 'googleId'>;
type AccountListItem = SafeAccount & { user: AccountWithUser['user'] };

function toSafeAccount(account: Account): SafeAccount {
  return {
    id: account.id,
    userId: account.userId,
    username: account.username,
    status: account.status,
    mustChangePassword: account.mustChangePassword,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

@Controller('v0/accounts')
@ApiBearerAuth()
export class AccountController {
  constructor(private readonly accountService: AccountService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateAccountWithUserDto) {
    const existing = await this.accountService.findByUsername(dto.username);
    if (existing) {
      throw new ConflictException({
        code: AccountErrorCode.USERNAME_ALREADY_EXISTS,
        message: `Username "${dto.username}" đã được sử dụng.`,
      });
    }

    const { user, account } =
      await this.accountService.createAccountWithUser(dto);

    return {
      user,
      account: toSafeAccount(account),
    };
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async findAll(): Promise<ApiResponse<AccountListItem[]>> {
    const accounts = await this.accountService.findAll();
    return {
      success: true,
      data: accounts.map(({ account, user }) => ({
        ...toSafeAccount(account),
        user,
      })),
    };
  }

  @Get(':id/details')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async findManagedDetails(@Param('id', ParseIntPipe) id: number) {
    const details = await this.accountService.findManagedDetails(id);
    if (!details) {
      throw new NotFoundException(`Account ${id} not found`);
    }

    return {
      success: true,
      data: {
        ...details,
        account: {
          ...toSafeAccount(details.account.account),
          user: details.account.user,
        },
      },
    };
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async findById(@Param('id', ParseIntPipe) id: number) {
    const account = await this.accountService.findById(id);
    if (!account) {
      throw new NotFoundException(`Account ${id} not found`);
    }
    return toSafeAccount(account);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async updateManagedAccount(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateManagedAccountDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const updated = await this.accountService.updateManagedAccount(
      id,
      dto,
      user.userId,
    );
    if (!updated) {
      throw new NotFoundException(`Account ${id} not found`);
    }

    return {
      success: true,
      data: {
        ...toSafeAccount(updated.account),
        user: updated.user,
      },
    };
  }

  @Post(':id/reset-password')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async resetPassword(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const result = await this.accountService.resetPassword(id, user.userId);
    if (!result) {
      throw new NotFoundException(`Account ${id} not found`);
    }

    return {
      success: true,
      data: {
        account: toSafeAccount(result.account),
        temporaryPassword: result.temporaryPassword,
      },
    };
  }

  @Post(':id/sessions/:sessionId/revoke')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async revokeSession(
    @Param('id', ParseIntPipe) id: number,
    @Param('sessionId') sessionId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const revoked = await this.accountService.revokeSession(
      id,
      sessionId,
      user.userId,
    );
    if (!revoked) {
      throw new NotFoundException('Phiên đăng nhập không tồn tại hoặc đã bị thu hồi.');
    }

    return { success: true, data: { revoked: true } };
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAccountStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const account = await this.accountService.updateStatus(
      id,
      dto.status,
      user.userId,
      dto.note,
    );
    if (!account) {
      throw new NotFoundException(`Account ${id} not found`);
    }

    return {
      success: true,
      data: toSafeAccount(account),
    };
  }
}
