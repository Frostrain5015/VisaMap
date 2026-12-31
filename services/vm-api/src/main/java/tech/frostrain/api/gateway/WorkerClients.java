package tech.frostrain.api.gateway;

import java.net.URI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import tech.frostrain.contracts.Messages.*;

@Configuration
public class WorkerClients {
    public interface Weather {
        Forecast at(double latitude, double longitude);
    }

    public interface Notifications {
        void publish(Reminder event);
        Inbox get(String owner);
    }

    private RestClient connect(URI base, String secret) {
        if (secret.isBlank() || !("https".equals(base.getScheme()) ||
                ("http".equals(base.getScheme()) && "127.0.0.1".equals(base.getHost())))) {
            throw new IllegalArgumentException("Configure authenticated loopback or HTTPS worker");
        }
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(1800);
        factory.setReadTimeout(10500);
        return RestClient.builder().baseUrl(base.toString()).requestFactory(factory)
            .defaultHeaders(h -> h.setBasicAuth("gateway", secret)).build();
    }

    @Bean
    Weather weather(@Value("${gateway.collector.url}") URI url,
                    @Value("${gateway.collector.secret}") String secret) {
        var http = connect(url, secret);
        return (lat, lon) -> http.get().uri("/internal/v1/weather?lat={lat}&lon={lon}", lat, lon)
            .retrieve().body(Forecast.class);
    }

    @Bean
    Notifications notifications(@Value("${gateway.notifier.url}") URI url,
                                @Value("${gateway.notifier.secret}") String secret) {
        var http = connect(url, secret);
        return new Notifications() {
            public void publish(Reminder event) {
                http.post().uri("/internal/v1/reminders").body(event).retrieve().toBodilessEntity();
            }
            public Inbox get(String owner) {
                return http.get().uri("/internal/v1/reminders/{owner}", owner).retrieve().body(Inbox.class);
            }
        };
    }
}
