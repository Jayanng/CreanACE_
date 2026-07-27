import { Module } from '@nestjs/common';
import { RampController } from './ramp.controller';

@Module({ controllers: [RampController] })
export class RampModule {}
