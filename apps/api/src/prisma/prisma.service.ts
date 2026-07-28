import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PrismaService.name);

  constructor() {
    const url = process.env.DATABASE_URL;
    super(
      url
        ? {
            datasources: { db: { url } },
            log: ['error', 'warn'],
          }
        : undefined,
    );
  }

  async onModuleInit() {
    if (!process.env.DATABASE_URL) {
      this.log.warn('DATABASE_URL missing — continuing without DB');
      return;
    }
    try {
      // Neon / network can hang forever without a hard ceiling — never block API boot.
      await Promise.race([
        (async () => {
          await this.$connect();
          await this.$queryRaw`SELECT 1`;
        })(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Prisma connect timed out after 8s')), 8_000),
        ),
      ]);
      this.log.log('Prisma connected to DATABASE_URL');
    } catch (e) {
      this.log.warn(
        `Prisma connect failed — continuing without DB: ${(e as Error).message}`,
      );
    }
  }

  async onModuleDestroy() {
    await this.$disconnect().catch(() => undefined);
  }
}
