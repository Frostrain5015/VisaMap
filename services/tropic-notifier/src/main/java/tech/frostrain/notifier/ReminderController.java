/** 出行提醒接收与投递控制器 */
package tech.frostrain.notifier;

import java.time.LocalDate;
import java.time.ZoneOffset;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import tech.frostrain.contracts.Messages.Inbox;
import tech.frostrain.contracts.Messages.Reminder;

@RestController
@RequestMapping("/internal/v1/reminders")
class ReminderController {
    private final JdbcTemplate db;

    ReminderController(JdbcTemplate db) {
        this.db = db;
    }

    @PostMapping
    void accept(@RequestBody Reminder event) {
        try {
            db.update("insert into reminder(event_id,owner_id,revision,departure) values(?,?,?,?)",
                event.eventId(), event.owner(), event.revision(), event.departure());
        } catch (DuplicateKeyException e) {
            if (!Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from reminder where event_id=?)",
                    Boolean.class, event.eventId()))) throw e;
        }
    }

    @GetMapping("/{owner}")
    Inbox inbox(@PathVariable String owner) {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        return db.query("select departure from reminder where owner_id=? order by revision desc limit 1",
            (rs, i) -> {
                LocalDate date = rs.getObject(1, LocalDate.class);
                return new Inbox(date, date != null && !date.isBefore(today) && !date.isAfter(today.plusDays(1)));
            }, owner).stream().findFirst().orElse(new Inbox(null, false));
    }
}
