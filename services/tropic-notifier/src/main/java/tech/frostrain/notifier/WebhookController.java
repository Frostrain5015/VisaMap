/** 统一外部 Webhook 安全投递控制器：收归所有第三方 HTTPS 回调出网请求，执行防 SSRF / DNS 重绑定校验与 Standard Webhooks 签名投递 */
package tech.frostrain.notifier;

import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.classic.methods.HttpPost;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.http.ContentType;
import org.apache.hc.core5.http.io.entity.ByteArrayEntity;
import org.apache.hc.core5.util.Timeout;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.contracts.Messages.WebhookChallenge;
import tech.frostrain.contracts.Messages.WebhookDelivery;
import tech.frostrain.contracts.Messages.WebhookResult;
import tech.frostrain.contracts.Messages.WebhookVerified;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/internal/v1/webhooks")
public class WebhookController {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JsonMapper json;

    public WebhookController(JsonMapper json) {
        this.json = json;
    }

    private record RawResponse(int status, byte[] body) {}

    static byte[] signingKey(String secret) {
        if (secret == null || !secret.startsWith("whsec_")) throw new IllegalArgumentException("Invalid webhook secret");
        byte[] bytes = Base64.getDecoder().decode(secret.substring(6));
        if (bytes.length < 24 || bytes.length > 64) throw new IllegalArgumentException("Invalid webhook secret");
        return bytes;
    }

    static URI callback(String url) {
        if (url == null || url.length() > 2048) throw new IllegalArgumentException("Invalid callback URL");
        URI uri = URI.create(url);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getHost().isBlank()
                || uri.getUserInfo() != null || uri.getFragment() != null
                || (uri.getPort() != -1 && uri.getPort() != 443)
                || uri.getHost().contains(":") || uri.getHost().matches("[0-9.]+")) {
            throw new IllegalArgumentException("Callback requires HTTPS on port 443");
        }
        return uri;
    }

    static boolean publicAddress(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) {
            return false;
        }
        byte[] b = address.getAddress();
        int a = b[0] & 255, c = b[1] & 255, d = b[2] & 255;
        if (b.length == 4) {
            return a > 0 && a < 224 && a != 10 && a != 127
                && !(a == 100 && c >= 64 && c <= 127)
                && !(a == 169 && c == 254)
                && !(a == 172 && c >= 16 && c <= 31)
                && !(a == 192 && (c == 0 || c == 168 || c == 88 && d == 99))
                && !(a == 198 && (c == 18 || c == 19 || c == 51 && d == 100))
                && !(a == 203 && c == 0 && d == 113);
        }
        return b.length == 16 && (a & 0xe0) == 0x20 && !(a == 0x20 && c == 0x02)
            && !(a == 0x20 && c == 0x01 && (d < 0x02 || d == 0x0d && (b[3] & 255) == 0xb8));
    }

    static String sign(String secret, String id, long timestamp, byte[] body) {
        byte[] key = signingKey(secret);
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            mac.update((id + "." + timestamp + ".").getBytes(StandardCharsets.UTF_8));
            return "v1," + Base64.getEncoder().encodeToString(mac.doFinal(body));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        } finally {
            Arrays.fill(key, (byte) 0);
        }
    }

    private RawResponse sendRaw(String url, String secret, String subscription, String id, byte[] body) throws IOException {
        URI uri = callback(url);
        if (body.length > 256 * 1024) throw new IllegalArgumentException("Event exceeds 256 KiB");
        DnsResolver resolver = new DnsResolver() {
            @Override
            public InetAddress[] resolve(String host) throws UnknownHostException {
                if (!host.equalsIgnoreCase(uri.getHost())) throw new UnknownHostException("Unexpected callback host");
                InetAddress[] addresses = InetAddress.getAllByName(host);
                if (addresses.length == 0 || Arrays.stream(addresses).anyMatch(a -> !publicAddress(a))) {
                    throw new UnknownHostException("Non-public callback address");
                }
                return addresses;
            }
            @Override
            public String resolveCanonicalHostname(String host) {
                return host;
            }
        };
        var manager = PoolingHttpClientConnectionManagerBuilder.create()
            .setDnsResolver(resolver)
            .setDefaultConnectionConfig(ConnectionConfig.custom()
                .setConnectTimeout(Timeout.ofSeconds(4))
                .setSocketTimeout(Timeout.ofSeconds(6))
                .build())
            .build();
        try (var client = HttpClients.custom()
                .setConnectionManager(manager)
                .disableRedirectHandling()
                .disableAutomaticRetries()
                .disableCookieManagement()
                .setDefaultRequestConfig(RequestConfig.custom()
                    .setConnectionRequestTimeout(Timeout.ofSeconds(2))
                    .setResponseTimeout(Timeout.ofSeconds(8))
                    .build())
                .build()) {
            var request = new HttpPost(uri);
            long ts = Instant.now().getEpochSecond();
            request.setHeader("webhook-id", id);
            request.setHeader("webhook-timestamp", Long.toString(ts));
            request.setHeader("webhook-signature", sign(secret, id, ts, body));
            request.setHeader("X-MCP-Subscription-Id", subscription);
            request.setEntity(new ByteArrayEntity(body, ContentType.APPLICATION_JSON));
            return client.execute(request, response -> {
                var entity = response.getEntity();
                byte[] data = new byte[0];
                if (entity != null) {
                    try (var stream = entity.getContent()) {
                        data = stream.readNBytes(4097);
                    }
                }
                if (data.length > 4096) throw new IOException("Callback response too large");
                return new RawResponse(response.getCode(), data);
            });
        }
    }

    @PostMapping("/verify")
    public WebhookVerified verify(@RequestBody WebhookChallenge req) {
        byte[] nonce = new byte[32];
        RANDOM.nextBytes(nonce);
        String challenge = Base64.getUrlEncoder().withoutPadding().encodeToString(nonce);
        try {
            byte[] payload = json.writeValueAsBytes(Map.of("type", "verification", "challenge", challenge));
            RawResponse answer = sendRaw(req.url(), req.secret(), req.subscriptionId(), "verify_" + UUID.randomUUID(), payload);
            if (answer.status() < 200 || answer.status() >= 300) return new WebhookVerified(false);
            String echoed = json.readTree(answer.body()).path("challenge").asString("");
            boolean matched = MessageDigest.isEqual(
                challenge.getBytes(StandardCharsets.UTF_8),
                echoed.getBytes(StandardCharsets.UTF_8)
            );
            return new WebhookVerified(matched);
        } catch (IOException | RuntimeException e) {
            return new WebhookVerified(false);
        }
    }

    @PostMapping("/deliver")
    public WebhookResult deliver(@RequestBody WebhookDelivery req) {
        try {
            byte[] body = req.payload() == null ? new byte[0] : req.payload().getBytes(StandardCharsets.UTF_8);
            RawResponse res = sendRaw(req.url(), req.secret(), req.subscriptionId(), req.eventId(), body);
            return new WebhookResult(res.status());
        } catch (IllegalArgumentException bad) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, bad.getMessage());
        } catch (IOException | RuntimeException failed) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Webhook delivery unavailable");
        }
    }
}
