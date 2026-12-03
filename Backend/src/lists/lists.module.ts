import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { FriendsModule } from '../friends/friends.module';
import { LiveModule } from '../live/live.module';
import { ListEntryComment } from './entities/list-entry-comment.entity';
import { ListEntryChatRead } from './entities/list-entry-chat-read.entity';
import { ListEntryFollower } from './entities/list-entry-follower.entity';
import { ListEntry } from './entities/list-entry.entity';
import { ListMember } from './entities/list-member.entity';
import { ListPreference } from './entities/list-preference.entity';
import { ListSection } from './entities/list-section.entity';
import { ListSettings } from './entities/list-settings.entity';
import { List } from './entities/list.entity';
import { ListAccessService } from './list-access.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { ListChangesService } from './list-changes.service';
import { ListContentService } from './list-content.service';
import { ListEntryChatService } from './list-entry-chat.service';
import { ListPreferencesService } from './list-preferences.service';
import { ListSettingsController } from './list-settings.controller';
import { ListSettingsService } from './list-settings.service';
import { ListsController } from './lists.controller';
import { ListsService } from './lists.service';

/** Shared shopping/todo lists, shareable with the owner's friends and group mates. */
@Module({
  imports: [
    AuthModule,
    DatabaseModule,
    FriendsModule,
    LiveModule,
    NotificationsModule,
    TypeOrmModule.forFeature([
      List,
      ListMember,
      ListSection,
      ListEntry,
      ListEntryComment,
      ListEntryFollower,
      ListEntryChatRead,
      ListSettings,
      ListPreference,
    ]),
  ],
  controllers: [ListsController, ListSettingsController],
  providers: [
    ListAccessService,
    ListChangesService,
    ListsService,
    ListContentService,
    ListEntryChatService,
    ListPreferencesService,
    ListSettingsService,
  ],
  exports: [ListAccessService, ListChangesService, ListsService],
})
export class ListsModule {}
