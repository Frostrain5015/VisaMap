/** 内部微服务 HTTP 客户端封装（天气、汇率、矢量瓦片与提醒投递） */
package tech.frostrain.api.gateway;

import java.net.URI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import tech.frostrain.contracts.Messages.*;

/**
 * 内部下游服务客户端配置类。
 * 通过带 Basic Auth 认证的 RestClient 对接 tropic-collector（天气、汇率、地图瓦片）与 tropic-notifier（出发提醒）。
 */
@Configuration
public class WorkerClients {
    /** 天气采集客户端接口。 */
    public interface Weather {
        Forecast at(double latitude, double longitude);
    }

    /** 汇率采集客户端接口。 */
    public interface Rates {
        ExchangeRates latest();
    }

    /** 矢量地图瓦片代理客户端接口。 */
    public interface Tiles {
        byte[] get(int z, int x, int y);
    }

    /** 出发提醒通知客户端接口。 */
    public interface Notifications {
        void publish(Reminder event);
        Inbox get(String owner);
        boolean mailReady();
        void send(Mail mail);
    }

    /**
     * 构造指向内部 worker 的受认证 RestClient。
     * 强制校验密钥非空，且仅允许 HTTPS 或本机回环地址（127.0.0.1），防止明文凭证泄露到公网。
     */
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

    /** 注册天气预报客户端 Bean。 */
    @Bean
    Weather weather(@Value("${gateway.collector.url}") URI url,
                    @Value("${gateway.collector.secret}") String secret) {
        var http = connect(url, secret);
        return (lat, lon) -> http.get().uri("/internal/v1/weather?lat={lat}&lon={lon}", lat, lon)
            .retrieve().body(Forecast.class);
    }

    /** 注册汇率客户端 Bean。 */
    @Bean
    Rates rates(@Value("${gateway.collector.url}") URI url,
                @Value("${gateway.collector.secret}") String secret) {
        var http = connect(url, secret);
        return () -> http.get().uri("/internal/v1/rates").retrieve().body(ExchangeRates.class);
    }

    /** 注册地图瓦片客户端 Bean（读超时放宽至 16s，兼容大瓦片或冷启动读取）。 */
    @Bean
    Tiles tiles(@Value("${gateway.collector.url}") URI url,
                @Value("${gateway.collector.secret}") String secret) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(1800);
        factory.setReadTimeout(16000);
        if (secret.isBlank() || !("https".equals(url.getScheme()) ||
                ("http".equals(url.getScheme()) && "127.0.0.1".equals(url.getHost())))) {
            throw new IllegalArgumentException("Configure authenticated loopback or HTTPS worker");
        }
        var http = RestClient.builder().baseUrl(url.toString()).requestFactory(factory)
            .defaultHeaders(h -> h.setBasicAuth("gateway", secret)).build();
        return (z, x, y) -> {
            byte[] body = http.get().uri("/internal/v1/tiles/{z}/{x}/{y}", z, x, y)
                .retrieve().body(byte[].class);
            return body != null ? body : new byte[0];
        };
    }

    /** 注册出发提醒通知服务客户端 Bean。 */
    @Bean
    Notifications notifications(@Value("${gateway.notifier.url}") URI url,
                                @Value("${gateway.notifier.secret}") String secret) {
        var http = connect(url, secret);
        return new Notifications() {
            public void publish(Reminder event) {
                http.post().uri("/internal/v1/reminders").body(event).retrieve().toBodilessEntity();
            }
            public boolean mailReady() {
                var status=http.get().uri("/internal/v1/mail").retrieve().body(MailStatus.class);
                return status!=null && status.ready();
            }
            public void send(Mail mail){
                http.post().uri("/internal/v1/mail").body(mail).retrieve().toBodilessEntity();
            }
            public Inbox get(String owner) {
                return http.get().uri("/internal/v1/reminders/{owner}", owner).retrieve().body(Inbox.class);
            }
        };
    }
}
