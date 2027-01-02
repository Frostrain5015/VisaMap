package tech.frostrain.api.gateway;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;
import static org.junit.jupiter.api.Assertions.*;

class CircuitBreakerTest {
    @Test
    void transitionsClosedToOpenToHalfOpenAndRecovers() {
        var cb = new CircuitBreaker("collector", 3, 5_000L);
        assertEquals(CircuitBreaker.State.CLOSED, cb.state());

        // 4xx 客户端错误不触发熔断计数
        for (int i = 0; i < 4; i++) {
            assertThrows(HttpClientErrorException.class, () ->
                cb.executeAt(1000L, () -> { throw new HttpClientErrorException(HttpStatus.BAD_REQUEST); }));
        }
        assertEquals(CircuitBreaker.State.CLOSED, cb.state());

        // 连续 3 次下游故障 -> 进入 OPEN
        for (int i = 0; i < 3; i++) {
            assertThrows(RestClientException.class, () ->
                cb.executeAt(1000L, () -> { throw new RestClientException("timeout"); }));
        }
        assertEquals(CircuitBreaker.State.OPEN, cb.state());

        // 冷却期内快速失败，不调用下游
        assertThrows(CircuitBreaker.CircuitOpenException.class, () ->
            cb.executeAt(2000L, () -> "should-not-run"));

        // 冷却期满（now >= 1000 + 5000）放行单次探测，成功后恢复 CLOSED
        long afterCooldown = System.currentTimeMillis() + 10_000L;
        assertEquals("ok", cb.executeAt(afterCooldown, () -> "ok"));
        assertEquals(CircuitBreaker.State.CLOSED, cb.state());
    }
}
