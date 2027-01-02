/** 行前简报聚合服务：向采集微服务拉取城市天气与实时汇率 */
package tech.frostrain.api.briefing;

import org.springframework.stereotype.Service;
import tech.frostrain.api.places.Directory;
import tech.frostrain.api.gateway.WorkerClients.Rates;
import tech.frostrain.api.gateway.WorkerClients.Weather;
import tech.frostrain.contracts.Messages.ExchangeRates;
import tech.frostrain.contracts.Messages.Forecast;

/**
 * 出行简报聚合服务。
 * 负责将城市坐标查询与下游采集服务（天气预报、实时汇率）衔接起来，为前端提供目的地基础信息。
 */
@Service
public record Briefings(Directory places, Weather forecasts, Rates exchangeRates) {
    /** 根据城市 ID 查询经纬度并拉取对应地点的天气预报。 */
    public Forecast weather(long cityId) {
        var point = places.get(cityId);
        return forecasts.at(point.latitude(), point.longitude());
    }

    /** 拉取最新基准汇率快照。 */
    public ExchangeRates rates() {
        return exchangeRates.latest();
    }
}
