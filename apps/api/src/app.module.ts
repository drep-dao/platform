import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { MeritModule } from './merit/merit.module';
import { RedisModule } from './redis/redis.module';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { PreferencesModule } from './users/preferences.module';
import { DrepModule } from './drep/drep.module';
import { AdminModule } from './admin/admin.module';
import { GovernanceModule } from './governance/governance.module';
import { TreasuryModule } from './treasury/treasury.module';
import { PublicConfigModule } from './config/config.module';
import { InternalProposalsModule } from './internal-proposals/internal-proposals.module';
import { CardanoModule } from './cardano/cardano.module';
import { RewardsModule } from './rewards/rewards.module';
import { SubmitterModule } from './submitter/submitter.module';
import { NotificationsModule } from './notifications/notifications.module';
import { JobsModule } from './jobs/jobs.module';
import { RequestsModule } from './requests/requests.module';
import { EventsModule } from './events/events.module';
import { GroupsModule } from './groups/groups.module';
import { DeployModule } from './deploy/deploy.module';
import { RuleDocumentsModule } from './rule-documents/rule-documents.module';
import { MeetingNotesModule } from './meeting-notes/meeting-notes.module';
import { SubcategoriesModule } from './subcategories/subcategories.module';
import { DecisionsModule } from './decisions/decisions.module';
import { ProposalCheckerModule } from './proposal-checker/proposal-checker.module';
import { CommentsModule } from './comments/comments.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Load the monorepo root .env when running from apps/api, then a local override.
      envFilePath: ['../../.env', '.env'],
    }),
    PrismaModule,
    MeritModule,
    RedisModule,
    RateLimitModule,
    CardanoModule,
    HealthModule,
    UsersModule,
    AuthModule,
    DrepModule,
    AdminModule,
    GovernanceModule,
    TreasuryModule,
    PublicConfigModule,
    RewardsModule,
    SubmitterModule,
    NotificationsModule,
    JobsModule,
    InternalProposalsModule,
    GroupsModule,
    RequestsModule,
    EventsModule,
    PreferencesModule,
    DeployModule,
    RuleDocumentsModule,
    MeetingNotesModule,
    SubcategoriesModule,
    DecisionsModule,
    ProposalCheckerModule,
    CommentsModule,
  ],
})
export class AppModule {}
