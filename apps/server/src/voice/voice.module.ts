import { Module } from '@nestjs/common';
import { VoiceConsentService } from './voice-consent.service.js';

@Module({
  providers: [VoiceConsentService],
  exports: [VoiceConsentService],
})
export class VoiceModule {}
