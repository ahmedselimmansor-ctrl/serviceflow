import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { createValidationPipe } from './common/pipes/validation-pipe.factory';
import { isOriginAllowed } from './common/utils/cors';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const logger = app.get(Logger);
  app.useLogger(logger);
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  const port = config.get<number>('PORT', 3000);
  const nodeEnv = config.get<string>('NODE_ENV', 'development');

  // Behind the Compose nginx reverse proxy, honour one X-Forwarded-For hop so
  // rate limiting sees the real client IP.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  // Registered before Nest's body parser so malformed JSON errors still get
  // a correlation id.
  app.use(requestIdMiddleware);

  app.use(
    helmet({
      // Swagger UI at /docs relies on inline scripts/styles; all other Helmet
      // protections (nosniff, frameguard, HSTS, etc.) remain enabled.
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      callback(null, isOriginAllowed(origin));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  });

  app.useGlobalPipes(createValidationPipe());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('ServiceFlow API')
    .setDescription(
      [
        'Backend API for **ServiceFlow** - a service request and assignment platform.',
        '',
        '### Roles',
        '- **CUSTOMER** - creates requests, lists/cancels their own pending requests.',
        '- **PROVIDER** - manages availability, discovers eligible work, accepts and completes requests.',
        '',
        '### Authentication',
        'Call `POST /auth/login` with a seeded demo account, then click **Authorize** and paste the JWT.',
        '',
        '### Error envelope',
        'Every error uses the same shape: `{ success: false, statusCode, error, code, message, details?, path, method, requestId, timestamp }`.',
        '',
        '### Assignment guarantees',
        'Concurrent accepts are arbitrated by PostgreSQL row locks, a conditional UPDATE, and a partial unique index that allows at most one ACCEPTED request per provider.',
      ].join('\n'),
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'JWT access token from /auth/login',
      },
      'bearer',
    )
    .addTag('Auth', 'Login and current user')
    .addTag('Providers', 'Availability management and nearby provider discovery')
    .addTag('Requests', 'Service request creation, listing and lifecycle transitions')
    .addTag('Health', 'Dependency health checks')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, document, {
    customSiteTitle: 'ServiceFlow API Documentation',
    swaggerOptions: { persistAuthorization: true, displayRequestDuration: true },
  });

  await app.listen(port, '0.0.0.0');

  logger.log(
    `ServiceFlow API listening on http://localhost:${port} (${nodeEnv}) - Swagger UI: http://localhost:${port}/docs`,
    'Bootstrap',
  );
}

bootstrap().catch((error) => {
  // Nest's logger may not be available if bootstrapping failed early.
  // eslint-disable-next-line no-console
  console.error('Fatal error during application bootstrap:', error);
  process.exit(1);
});
