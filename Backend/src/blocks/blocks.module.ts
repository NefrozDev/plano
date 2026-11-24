import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { LiveModule } from '../live/live.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BlocksController } from './blocks.controller';
import { BlocksService } from './blocks.service';
import { UserBlock } from './user-block.entity';

/**
 * Blocking people. Friends and groups read blocks through `hiddenUserIds()`
 * rather than this module, so it can end friendships without a module cycle.
 */
@Module({
  imports: [
    AuthModule,
    DatabaseModule,
    LiveModule,
    NotificationsModule,
    TypeOrmModule.forFeature([UserBlock]),
  ],
  controllers: [BlocksController],
  providers: [BlocksService],
})
export class BlocksModule {}
