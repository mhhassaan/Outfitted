import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './config/config.module';
import { PasswordService } from './auth/password.service';
import { PrismaService } from './prisma/prisma.service';
import { assertNoDemoPasswords } from './seed/demo-guard';
import { setupApp } from './setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: false });
  app.enableShutdownHooks();
  setupApp(app);
  const config = app.get<AppConfig>(APP_CONFIG);
  if (config.isProduction) await assertNoDemoPasswords(app.get(PrismaService), app.get(PasswordService));
  await app.listen(config.port);
}
bootstrap().catch((e) => {
  console.error(e);
  process.exit(1);
});
