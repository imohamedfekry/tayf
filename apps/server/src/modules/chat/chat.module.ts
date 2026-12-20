import { Module } from "@nestjs/common";
import { VoiceModule } from "../../voice/voice.module.js";
import { ChatGateway } from "./chat.gateway.js";

@Module({ imports: [VoiceModule], providers: [ChatGateway] })
export class ChatModule {}