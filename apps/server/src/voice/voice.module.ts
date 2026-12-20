import { Module } from '@nestjs/common';
import { VoiceConsentService } from './voice-consent.service.js';
import { StoresModule } from '../storage/stores.module.js';

@Module({
  imports: [StoresModule],
  providers: [VoiceConsentService],
  exports: [VoiceConsentService],
})
export class VoiceModule {}
