import { Global, Module } from '@nestjs/common';
import { AppConfig, loadConfig } from './env.schema';
import { loadDotEnv } from './load-env';

/** Injection token for the validated, typed configuration. */
export const APP_CONFIG = Symbol('APP_CONFIG');
export type { AppConfig };

@Global()
@Module({
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: (): AppConfig => {
        loadDotEnv();
        return loadConfig(process.env);
      },
    },
  ],
  exports: [APP_CONFIG],
})
export class ConfigModule {}
