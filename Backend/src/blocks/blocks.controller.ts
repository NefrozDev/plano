import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { BlockedUser } from '@plano/common';
import { AllowedOriginGuard } from '../auth/allowed-origin.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { BlocksService } from './blocks.service';

/** `PUT /blocks/:userId` blocks, `DELETE` unblocks: the block is named by who it is about. */
@Controller('blocks')
@UseGuards(AllowedOriginGuard, SessionAuthGuard)
export class BlocksController {
  constructor(private readonly blocks: BlocksService) {}

  @Get()
  findAll(@CurrentUser('id') userId: string): Promise<BlockedUser[]> {
    return this.blocks.list(userId);
  }

  @Put(':userId')
  block(
    @CurrentUser('id') userId: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
  ): Promise<BlockedUser> {
    return this.blocks.block(userId, targetUserId);
  }

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  unblock(
    @CurrentUser('id') userId: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
  ): Promise<void> {
    return this.blocks.unblock(userId, targetUserId);
  }
}
