import { Module } from "@nestjs/common";
import { MediaController } from "./media.controller";
import { MediaService } from "./media.service";
import { VideoCompressorService } from "./video-compressor.service";
import { VideoCronController } from "./video-cron.controller";
import { MediaUploadInterceptor, VideoCompleteInterceptor } from "./upload.interceptor";

@Module({
  controllers: [MediaController, VideoCronController],
  providers: [
    MediaService,
    MediaUploadInterceptor,
    VideoCompleteInterceptor,
    VideoCompressorService,
  ],
  exports: [MediaService, VideoCompressorService],
})
export class MediaModule {}
