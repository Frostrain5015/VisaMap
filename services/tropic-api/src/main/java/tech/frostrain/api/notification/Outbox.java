/** 出行提醒发件箱调度器：扫描临近出发的行程并投递至通知服务 */
package tech.frostrain.api.notification;

import java.time.LocalDate;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClientException;
import tech.frostrain.api.gateway.WorkerClients.Notifications;
import tech.frostrain.contracts.Messages.Reminder;

@Service
public class Outbox {
    private final JdbcTemplate db;
    private final Notifications gateway;

    public Outbox(JdbcTemplate db, Notifications gateway) {
        this.db = db;
        this.gateway = gateway;
    }

    public void append(String owner, long revision, LocalDate departure) {
        db.update("insert into reminder_outbox(event_id,owner_id,revision,departure) values(?,?,?,?)",
            UUID.randomUUID(), owner, revision, departure);
    }

    @Scheduled(fixedDelayString = "${notification.poll-ms:3000}")
    public void deliver() {
        var pending = db.query("select * from reminder_outbox where next_try<=? order by next_try,revision limit 10",
            (row, i) -> new Reminder(row.getObject("event_id", UUID.class), row.getString("owner_id"),
                row.getLong("revision"), row.getObject("departure", LocalDate.class)), System.currentTimeMillis());
        for (Reminder event : pending) {
            try {
                gateway.publish(event);
                db.update("delete from reminder_outbox where event_id=?", event.eventId());
            } catch (RestClientException unavailable) {
                db.update("update reminder_outbox set next_try=?, attempt_count=attempt_count+1 where event_id=?",
                    System.currentTimeMillis() + 30000, event.eventId());
            }
        }
    }
}
