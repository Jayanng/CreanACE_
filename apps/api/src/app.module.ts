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

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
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
  ],
})
export class AppModule {}
