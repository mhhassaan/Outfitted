import { Module } from '@nestjs/common';
import { SeedModule } from '../seed/seed.module';
import { DemoResetController } from './demo-reset.controller';
import { DemoResetService } from './demo-reset.service';

@Module({
  imports: [SeedModule],
  controllers: [DemoResetController],
  providers: [DemoResetService],
})
export class DemoModule {}
