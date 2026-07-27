import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { CleanverseModule } from './cleanverse/cleanverse.module';
import { HealthModule } from './health/health.module';
import { APassModule } from './apass/apass.module';
import { ATokenModule } from './atoken/atoken.module';
import { ValidatorModule } from './validator/validator.module';
import { MarketModule } from './market/market.module';
import { ComplianceModule } from './compliance/compliance.module';
import { RampModule } from './ramp/ramp.module';
import { WebhookModule } from './webhooks/webhook.module';
import { EventsModule } from './events/events.module';
import { ChainModule } from './chain/chain.module';
import { IndexerModule } from './indexer/indexer.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Load monorepo root secrets without committing them
      envFilePath: ['.env', '../../.env', '../../.env.deploy', '../../.env.sandbox'],
    }),
    PrismaModule,
    ChainModule,
    CleanverseModule,
    HealthModule,
    APassModule,
    ATokenModule,
    ValidatorModule,
    MarketModule,
    ComplianceModule,
    RampModule,
    WebhookModule,
    EventsModule,
    IndexerModule,
  ],
})
export class AppModule {}
