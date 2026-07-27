import { Module } from '@nestjs/common';
import { ValidatorController } from './validator.controller';

@Module({ controllers: [ValidatorController] })
export class ValidatorModule {}
