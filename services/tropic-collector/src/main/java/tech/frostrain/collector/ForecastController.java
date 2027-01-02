/** 全球城市天气预报采集控制器（对接 Open-Meteo 并内置内存缓存与退避兜底） */
package tech.frostrain.collector;

import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.IntStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import tech.frostrain.contracts.Messages.*;

@RestController
class ForecastController {
    private record Position(double lat, double lon) {}
    private record Daily(List<LocalDate> time, List<Double> temperature_2m_max,
        List<Double> temperature_2m_min, List<Integer> precipitation_probability_max, List<Integer> weather_code) {}
    private record Report(String timezone, Daily daily) {}

    private final ConcurrentHashMap<Position, Forecast> cache = new ConcurrentHashMap<>();
    private final RestClient provider;
    private final long ttl;

    ForecastController(@Value("${forecast.provider}") String url, @Value("${forecast.ttl}") Duration ttl) {
        this.ttl = ttl.toMillis();
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(3200);
        factory.setReadTimeout(5800);
        provider = RestClient.builder().baseUrl(url).requestFactory(factory).build();
    }

    @Scheduled(fixedDelay = 60000)
    void prune() {
        cache.values().removeIf(v -> System.currentTimeMillis() - v.fetchedAt() > ttl);
    }

    @GetMapping("/internal/v1/weather")
    Forecast weather(@RequestParam double lat, @RequestParam double lon) {
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        try {
            return cache.compute(new Position(lat, lon), (key, old) -> {
                if (old != null && System.currentTimeMillis() - old.fetchedAt() < ttl) return old;
                Report report = provider.get().uri("/v1/forecast?latitude={x}&longitude={y}&timezone=auto&forecast_days=14"
                    + "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code", lat, lon)
                    .retrieve().body(Report.class);
                Daily d = report.daily();
                var days = IntStream.range(0, d.time().size())
                    .filter(i -> d.temperature_2m_min().get(i) != null && d.temperature_2m_max().get(i) != null)
                    .mapToObj(i -> new ForecastDay(d.time().get(i), d.temperature_2m_max().get(i),
                        d.temperature_2m_min().get(i), d.precipitation_probability_max().get(i),
                        d.weather_code().get(i))).toList();
                if (days.isEmpty()) throw new IllegalStateException("No forecast coverage");
                return new Forecast("Open-Meteo", report.timezone(), System.currentTimeMillis(), days);
            });
        } catch (RuntimeException e) {
            org.slf4j.LoggerFactory.getLogger(ForecastController.class)
                .warn("Forecast provider unavailable ({})", e.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }
}
