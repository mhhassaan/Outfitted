import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './config/config.module';
import { setupApp } from './setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: false });
  app.enableShutdownHooks();
  setupApp(app);
  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.port);
}
bootstrap().catch((e) => {
  console.error(e);
  process.exit(1);
});
