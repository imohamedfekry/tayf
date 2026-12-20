import { Module } from "@nestjs/common";
import { VoiceModule } from "../../voice/voice.module.js";
import { RedisModule } from "../../redis/redis.module.js";
import { ChatGateway } from "./chat.gateway.js";

@Module({ imports: [VoiceModule, RedisModule], providers: [ChatGateway] })
export class ChatModule {}