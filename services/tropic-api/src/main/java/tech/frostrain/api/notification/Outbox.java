/** 出行提醒事务发件箱调度器：基于 FOR UPDATE SKIP LOCKED 租约抢占、指数退避与死信隔离（DLQ）投递事件 */
package tech.frostrain.api.notification;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClientException;
import tech.frostrain.api.gateway.WorkerClients.Notifications;
import tech.frostrain.contracts.Messages.Reminder;

@Service
public class Outbox {
    private static final Logger log = LoggerFactory.getLogger(Outbox.class);
    static final int MAX_ATTEMPTS = 8;
    private static final long LEASE_MS = 60_000L;

    private record LeasedEvent(Reminder reminder, int attempts) {}

    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final Notifications gateway;

    public Outbox(JdbcTemplate db, TransactionTemplate tx, Notifications gateway) {
        this.db = db;
        this.tx = tx;
        this.gateway = gateway;
    }

    public void append(String owner, long revision, LocalDate departure) {
        db.update(
            "insert into reminder_outbox(event_id,owner_id,revision,departure,status,next_try) values(?,?,?,?,?,?)",
            UUID.randomUUID(), owner, revision, departure, "pending", 0L
        );
    }

    static long backoffMs(int attempt) {
        return Math.min(3_600_000L, 15_000L * (1L << Math.min(attempt, 10)));
    }

    @Scheduled(fixedDelayString = "${notification.poll-ms:3000}")
    public void deliver() {
        long now = System.currentTimeMillis();
        // 第一阶段（短事务 <2ms）：使用 FOR UPDATE SKIP LOCKED 抢占待发记录并写入 60s 租约，不跨网络 I/O 持有数据库行锁
        List<LeasedEvent> leased = tx.execute(status -> {
            List<LeasedEvent> batch = db.query(
                "select event_id,owner_id,revision,departure,attempt_count from reminder_outbox "
                    + "where status='pending' and next_try<=? order by next_try,revision limit 10 for update skip locked",
                (row, i) -> new LeasedEvent(
                    new Reminder(
                        row.getObject("event_id", UUID.class),
                        row.getString("owner_id"),
                        row.getLong("revision"),
                        row.getObject("departure", LocalDate.class)
                    ),
                    row.getInt("attempt_count")
                ),
                now
            );
            for (LeasedEvent item : batch) {
                db.update(
                    "update reminder_outbox set next_try=? where event_id=?",
                    now + LEASE_MS, item.reminder().eventId()
                );
            }
            return batch;
        });
        if (leased == null || leased.isEmpty()) return;

        // 第二阶段（事务外执行网络调用）：成功即删除，超限转入 dead_letter 隔离，避免坏消息队头阻塞
        for (LeasedEvent item : leased) {
            Reminder event = item.reminder();
            try {
                gateway.publish(event);
                db.update("delete from reminder_outbox where event_id=?", event.eventId());
            } catch (RestClientException ex) {
                int nextAttempt = item.attempts() + 1;
                String summary = ex.getClass().getSimpleName();
                if (nextAttempt >= MAX_ATTEMPTS) {
                    db.update(
                        "update reminder_outbox set status='dead_letter', attempt_count=?, last_error=? where event_id=?",
                        nextAttempt, summary, event.eventId()
                    );
                    log.error("Outbox event {} moved to dead_letter after {} attempts ({})",
                        event.eventId(), nextAttempt, summary);
                } else {
                    long retryAt = System.currentTimeMillis() + backoffMs(nextAttempt);
                    db.update(
                        "update reminder_outbox set attempt_count=?, next_try=?, last_error=? where event_id=?",
                        nextAttempt, retryAt, summary, event.eventId()
                    );
                }
            }
        }
    }
}
