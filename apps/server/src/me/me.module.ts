import { Module } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module';
import { MeController } from './me.controller';
import { MeService } from './me.service';

@Module({
  imports: [DevicesModule],
  controllers: [MeController],
  providers: [MeService],
})
export class MeModule {}
