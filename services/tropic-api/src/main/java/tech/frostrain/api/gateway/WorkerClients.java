/** 内部微服务 HTTP 客户端封装：基于 HttpClient5 连接池与独立三态熔断器对接 collector 与 notifier */
package tech.frostrain.api.gateway;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.util.TimeValue;
import org.apache.hc.core5.util.Timeout;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.HttpComponentsClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import tech.frostrain.contracts.Messages.*;

@Configuration
public class WorkerClients {
    public interface Weather {
        Forecast at(double latitude, double longitude);
    }

    public interface Rates {
        ExchangeRates latest();
    }

    public interface Tiles {
        byte[] get(int z, int x, int y);
    }

    public interface Notifications {
        void publish(Reminder event);
        Inbox get(String owner);
        boolean mailReady();
        void send(Mail mail);
        boolean verifyWebhook(WebhookChallenge challenge);
        int deliverWebhook(WebhookDelivery delivery);
    }

    private final List<CloseableHttpClient> managedClients = new ArrayList<>();
    private final CircuitBreaker collectorBreaker = new CircuitBreaker("tropic-collector", 5, 15_000L);
    private final CircuitBreaker notifierBreaker = new CircuitBreaker("tropic-notifier", 5, 15_000L);

    @PreDestroy
    void closePools() {
        for (CloseableHttpClient client : managedClients) {
            try {
                client.close();
            } catch (IOException ignored) {
            }
        }
    }

    private RestClient connect(URI base, String secret, long readTimeoutMs, int maxTotal, int maxPerRoute) {
        if (secret.isBlank() || !("https".equals(base.getScheme()) ||
                ("http".equals(base.getScheme()) && "127.0.0.1".equals(base.getHost())))) {
            throw new IllegalArgumentException("Configure authenticated loopback or HTTPS worker");
        }
        PoolingHttpClientConnectionManager pool = PoolingHttpClientConnectionManagerBuilder.create()
            .setMaxConnTotal(maxTotal)
            .setMaxConnPerRoute(maxPerRoute)
            .setDefaultConnectionConfig(ConnectionConfig.custom()
                .setConnectTimeout(Timeout.ofMilliseconds(1800))
                .setSocketTimeout(Timeout.ofMilliseconds(readTimeoutMs))
                .setTimeToLive(TimeValue.ofMinutes(5))
                .setValidateAfterInactivity(TimeValue.ofSeconds(10))
                .build())
            .build();
        CloseableHttpClient httpClient = HttpClients.custom()
            .setConnectionManager(pool)
            .disableAutomaticRetries()
            .disableCookieManagement()
            .setDefaultRequestConfig(RequestConfig.custom()
                .setConnectionRequestTimeout(Timeout.ofMilliseconds(1500))
                .setResponseTimeout(Timeout.ofMilliseconds(readTimeoutMs))
                .build())
            .evictExpiredConnections()
            .evictIdleConnections(TimeValue.ofSeconds(60))
            .build();
        managedClients.add(httpClient);
        HttpComponentsClientHttpRequestFactory factory = new HttpComponentsClientHttpRequestFactory(httpClient);
        return RestClient.builder()
            .baseUrl(base.toString())
            .requestFactory(factory)
            .defaultHeaders(h -> h.setBasicAuth("gateway", secret))
            .build();
    }

    @Bean
    Weather weather(@Value("${gateway.collector.url}") URI url,
                    @Value("${gateway.collector.secret}") String secret) {
        var http = connect(url, secret, 10_500L, 24, 16);
        return (lat, lon) -> collectorBreaker.execute(() ->
            http.get().uri("/internal/v1/weather?lat={lat}&lon={lon}", lat, lon)
                .retrieve().body(Forecast.class));
    }

    @Bean
    Rates rates(@Value("${gateway.collector.url}") URI url,
                @Value("${gateway.collector.secret}") String secret) {
        var http = connect(url, secret, 10_500L, 12, 8);
        return () -> collectorBreaker.execute(() ->
            http.get().uri("/internal/v1/rates").retrieve().body(ExchangeRates.class));
    }

    @Bean
    Tiles tiles(@Value("${gateway.collector.url}") URI url,
                @Value("${gateway.collector.secret}") String secret) {
        var http = connect(url, secret, 16_000L, 48, 32);
        return (z, x, y) -> collectorBreaker.execute(() -> {
            byte[] body = http.get().uri("/internal/v1/tiles/{z}/{x}/{y}", z, x, y)
                .retrieve().body(byte[].class);
            return body != null ? body : new byte[0];
        });
    }

    @Bean
    Notifications notifications(@Value("${gateway.notifier.url}") URI url,
                                @Value("${gateway.notifier.secret}") String secret) {
        var http = connect(url, secret, 12_000L, 24, 16);
        return new Notifications() {
            public void publish(Reminder event) {
                notifierBreaker.run(() ->
                    http.post().uri("/internal/v1/reminders").body(event).retrieve().toBodilessEntity());
            }
            public boolean mailReady() {
                return notifierBreaker.execute(() -> {
                    var status = http.get().uri("/internal/v1/mail").retrieve().body(MailStatus.class);
                    return status != null && status.ready();
                });
            }
            public void send(Mail mail) {
                notifierBreaker.run(() ->
                    http.post().uri("/internal/v1/mail").body(mail).retrieve().toBodilessEntity());
            }
            public Inbox get(String owner) {
                return notifierBreaker.execute(() ->
                    http.get().uri("/internal/v1/reminders/{owner}", owner).retrieve().body(Inbox.class));
            }
            public boolean verifyWebhook(WebhookChallenge challenge) {
                return notifierBreaker.execute(() -> {
                    var res = http.post().uri("/internal/v1/webhooks/verify").body(challenge)
                        .retrieve().body(WebhookVerified.class);
                    return res != null && res.verified();
                });
            }
            public int deliverWebhook(WebhookDelivery delivery) {
                return notifierBreaker.execute(() -> {
                    var res = http.post().uri("/internal/v1/webhooks/deliver").body(delivery)
                        .retrieve().body(WebhookResult.class);
                    return res != null ? res.status() : 503;
                });
            }
        };
    }
}
