import sharp from "sharp";

import { mediaQueueService } from "../../../utils/boundedQueue";
import { MAX_SAFE_IMAGE_PIXELS } from "../../../utils/imageSafety";
import type { DailyWeatherSummary } from "./bmkgForecast.helper";
import type { NightlyDigestBonus } from "./bmkgForecastFormatter.helper";
import { buildNightlyWeatherCardSvg, buildSingleCityWeatherCardSvg } from "./bmkgWeatherCard.svg";

export class BmkgWeatherCardService {
  async renderNightlyWeatherCard(
    targetDateLabel: string,
    summaries: readonly DailyWeatherSummary[],
    bonus?: NightlyDigestBonus,
  ): Promise<Buffer> {
    const { svg } = buildNightlyWeatherCardSvg(targetDateLabel, summaries, bonus);
    return mediaQueueService.imageComputeQueue.run(() =>
      sharp(Buffer.from(svg), { limitInputPixels: MAX_SAFE_IMAGE_PIXELS }).png().toBuffer(),
    );
  }

  async renderSingleCityWeatherCard(summary: DailyWeatherSummary): Promise<Buffer> {
    const { svg } = buildSingleCityWeatherCardSvg(summary);
    return mediaQueueService.imageComputeQueue.run(() =>
      sharp(Buffer.from(svg), { limitInputPixels: MAX_SAFE_IMAGE_PIXELS }).png().toBuffer(),
    );
  }
}

export const bmkgWeatherCardService = new BmkgWeatherCardService();
