/** 轻量级无锁三态熔断器（CLOSED / OPEN / HALF_OPEN）：保护核心网关免受下游慢响应或雪崩拖垮 */
package tech.frostrain.api.gateway;

import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;

public final class CircuitBreaker {
    public enum State { CLOSED, OPEN, HALF_OPEN }

    public static final class CircuitOpenException extends RestClientException {
        public CircuitOpenException(String name) {
            super("Circuit breaker open for downstream service: " + name);
        }
    }

    private record Snapshot(State state, int failures, long openUntilMs, boolean probeInFlight) {}

    private final String name;
    private final int failureThreshold;
    private final long openDurationMs;
    private final AtomicReference<Snapshot> ref = new AtomicReference<>(new Snapshot(State.CLOSED, 0, 0L, false));

    public CircuitBreaker(String name, int failureThreshold, long openDurationMs) {
        if (failureThreshold < 1 || openDurationMs < 100) {
            throw new IllegalArgumentException("Invalid circuit breaker thresholds");
        }
        this.name = name;
        this.failureThreshold = failureThreshold;
        this.openDurationMs = openDurationMs;
    }

    public State state() {
        return ref.get().state();
    }

    public <T> T execute(Supplier<T> call) {
        return executeAt(System.currentTimeMillis(), call);
    }

    public void run(Runnable call) {
        execute(() -> {
            call.run();
            return null;
        });
    }

    <T> T executeAt(long now, Supplier<T> call) {
        boolean isProbe = acquirePermission(now);
        try {
            T result = call.get();
            onSuccess();
            return result;
        } catch (HttpClientErrorException clientErr) {
            // 4xx 属于客户端业务参数错误，不计入下游健康故障
            if (isProbe) onSuccess();
            throw clientErr;
        } catch (RuntimeException ex) {
            onFailure(System.currentTimeMillis());
            throw ex;
        }
    }

    private boolean acquirePermission(long now) {
        while (true) {
            Snapshot cur = ref.get();
            if (cur.state() == State.CLOSED) {
                return false;
            }
            if (cur.state() == State.OPEN) {
                if (now < cur.openUntilMs()) {
                    throw new CircuitOpenException(name);
                }
                Snapshot next = new Snapshot(State.HALF_OPEN, cur.failures(), cur.openUntilMs(), true);
                if (ref.compareAndSet(cur, next)) {
                    return true;
                }
                continue;
            }
            // HALF_OPEN：同一时刻仅放行单次探测请求，避免恢复瞬间发生惊群请求
            if (cur.probeInFlight()) {
                throw new CircuitOpenException(name);
            }
            Snapshot next = new Snapshot(State.HALF_OPEN, cur.failures(), cur.openUntilMs(), true);
            if (ref.compareAndSet(cur, next)) {
                return true;
            }
        }
    }

    private void onSuccess() {
        ref.set(new Snapshot(State.CLOSED, 0, 0L, false));
    }

    private void onFailure(long now) {
        while (true) {
            Snapshot cur = ref.get();
            if (cur.state() == State.HALF_OPEN) {
                Snapshot reopened = new Snapshot(State.OPEN, failureThreshold, now + openDurationMs, false);
                if (ref.compareAndSet(cur, reopened)) return;
                continue;
            }
            int nextFailures = cur.failures() + 1;
            Snapshot next = nextFailures >= failureThreshold
                ? new Snapshot(State.OPEN, nextFailures, now + openDurationMs, false)
                : new Snapshot(State.CLOSED, nextFailures, 0L, false);
            if (ref.compareAndSet(cur, next)) return;
        }
    }
}
