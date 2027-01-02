/** 全球实时货币汇率采集控制器（以 CNY 为基准并缓存刷新） */
package tech.frostrain.collector;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.contracts.Messages.ExchangeRates;

@RestController
class RatesController {
    private static final Logger log = LoggerFactory.getLogger(RatesController.class);

    private record ErApiResponse(String result, String base_code, Map<String, Double> rates) {}

    private final AtomicReference<ExchangeRates> cached = new AtomicReference<>();
    private final RestClient provider;
    private final long ttl;

    RatesController(
            @Value("${rates.provider:https://open.er-api.com}") String url,
            @Value("${rates.ttl:6h}") Duration ttl) {
        this.ttl = ttl.toMillis();
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(3500);
        factory.setReadTimeout(7500);
        this.provider = RestClient.builder().baseUrl(url).requestFactory(factory).build();
    }

    @GetMapping("/internal/v1/rates")
    ExchangeRates latest() {
        ExchangeRates current = cached.get();
        long now = System.currentTimeMillis();
        if (current != null && now - current.fetchedAt() < ttl) {
            return current;
        }
        synchronized (this) {
            current = cached.get();
            now = System.currentTimeMillis();
            if (current != null && now - current.fetchedAt() < ttl) {
                return current;
            }
            try {
                ErApiResponse body = provider.get()
                        .uri("/v6/latest/CNY")
                        .retrieve()
                        .body(ErApiResponse.class);
                if (body == null || body.rates() == null || body.rates().isEmpty()) {
                    throw new IllegalStateException("Empty exchange rates response");
                }
                ExchangeRates fresh = new ExchangeRates(
                        "CNY",
                        "ExchangeRate-API",
                        System.currentTimeMillis(),
                        Map.copyOf(body.rates()));
                cached.set(fresh);
                return fresh;
            } catch (RuntimeException e) {
                log.warn("Exchange rate provider unavailable ({})", e.getClass().getSimpleName());
                if (current != null) {
                    return current;
                }
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
            }
        }
    }
}
