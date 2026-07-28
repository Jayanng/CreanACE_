import './load-env';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/http-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  // CORS allowlist: comma-separated `CORS_ORIGIN` env var, OR a sensible set of
  // dev defaults (localhost:3000 + codespace/gitpod/ngrok style hostnames).
  // Note that the browser hitting the same-origin Next.js rewrites (`/apass/...`
  // served by `:3000`) never hits CORS — this list is only for any *direct*
  // cross-origin callers (e.g. a hosted dev API explorer, ad-hoc curl, or a
  // back-end-to-back-end call from a staging web deploy).
  const defaultOrigins = [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    // GitHub Codespaces: xxx-3000.app.github.dev / user.github.dev (HTTPS)
    /^https:\/\/[\w-]+-3000\.app\.github\.dev$/,
    /^https:\/\/[\w-]+-3000\.user\.github\.dev$/,
    /^https:\/\/[\w-]+-3000\.github\.dev$/,
    // Gitpod: *.gitpod.io
    /^https:\/\/[\w-]+-3000\.[\w-]+\.gitpod\.io$/,
    // VS Code port forwarding: *.tunnel.dev etc.
    /^https:\/\/[\w-]+-3000\.tunnel\.dev$/,
  ];
  const envOrigins = process.env.CORS_ORIGIN?.split(',').map((s) => s.trim()).filter(Boolean);
  const allowedOrigins = envOrigins?.length ? envOrigins : defaultOrigins;
  app.enableCors({
    origin: (origin, callback) => {
      // Same-origin / non-browser requests (curl, server-to-server): allow.
      if (!origin) return callback(null, true);
      if (allowedOrigins.some((o) => (typeof o === 'string' ? o === origin : o.test(origin)))) {
        return callback(null, true);
      }
      return callback(new Error(`CORS: origin ${origin} not allowed`));
    },
    credentials: true,
  });
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  const port = Number(process.env.PORT ?? 3001);
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`CleanACE API listening on :${port}`);
}

bootstrap();
