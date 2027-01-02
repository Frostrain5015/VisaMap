/** 工作区持久化服务：基于乐观锁 revision 管理用户证件、行程与收藏快照 */
package tech.frostrain.api.workspace;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.api.eligibility.Confirmation;
import tech.frostrain.api.notification.Outbox;
import tech.frostrain.api.travel.Journey;
import tech.frostrain.api.travel.Stop;
import tech.frostrain.api.wallet.Authorization;
import tech.frostrain.api.wallet.Selection;
import tech.frostrain.api.gateway.WorkerClients.Notifications;
import tech.frostrain.contracts.Messages.Inbox;
import tools.jackson.databind.json.JsonMapper;

@Service
public class WorkspaceService {
    public record State(@Valid @NotNull Selection query,
        @NotNull @Size(max=500) List<@NotNull @Valid Confirmation> facts,
        @NotNull @Size(max=8) List<@NotBlank @Size(max=30) String> tools,
        @NotNull @Size(max=300) List<@NotNull @Valid Stop> line,
        @NotNull @Size(max=2000) List<@NotNull @Valid Stop> trips,
        @NotNull @Size(max=500) List<@NotBlank @Size(max=200) String> favs, boolean reminders,
        @Size(max=100) List<@NotNull @Valid Journey> journeys,
        @Size(max=100) List<@NotNull @Valid Authorization> visas,
        @Positive Long homeCityId) {}
    public record Snapshot(@Min(0) long revision, @NotNull @Valid State state) {}
    /** 助手只替换明确变更的字段，其余档案保持当前版本。 */
    public static State plan(State s,List<Stop> line,List<Stop> trips,List<Journey> journeys,List<String> favs) {
        return new State(s.query,s.facts,s.tools,line,trips,favs,
            line.stream().anyMatch(t->t.recorded()==null && t.reminderDays()!=null && t.reminderDays()>0
                || t.reminderDays()==null && s.reminders),journeys,s.visas,s.homeCityId);
    }
    private record Stored(String owner, Snapshot snapshot) {}

    private final JdbcTemplate db;
    private final JsonMapper json;
    private final Outbox outbox;
    private final Notifications notifications;

    public WorkspaceService(JdbcTemplate db, JsonMapper json, Outbox outbox, Notifications notifications) {
        this.db = db;
        this.json = json;
        this.outbox = outbox;
        this.notifications = notifications;
    }

    private Stored current(String subject) {
        return db.query("select * from workspace where subject=?", (rs, i) ->
            new Stored(rs.getString("owner_id"), new Snapshot(rs.getLong("revision"),
                json.readValue(rs.getString("payload"), State.class))), subject)
            .stream().findFirst().orElseGet(() -> new Stored(UUID.randomUUID().toString(), new Snapshot(0, null)));
    }

    public Snapshot load(String subject) {
        return current(subject).snapshot();
    }

    /** 新账号可直接生成首份草案，缺省状态仅在明确确认时写入。 */
    public Snapshot forPlanning(String subject){
        var saved=load(subject);
        if(saved.state()!=null)return saved;
        var today=LocalDate.now(java.time.ZoneId.of("Asia/Shanghai"));
        var query=new Selection(List.of("id-cn","passport-cn"),Map.of(),true,
            new Selection.Dates(today.plusDays(1),today.plusDays(7),"tourism"));
        return new Snapshot(0,new State(query,List.of(),List.of(),List.of(),List.of(),List.of(),false,List.of(),List.of(),null));
    }

    public Inbox inbox(String subject) {
        var row = current(subject);
        if (row.snapshot.state == null || !row.snapshot.state.reminders) return new Inbox(null, false);
        return notifications.get(row.owner);
    }

    private ResponseStatusException conflict() {
        return new ResponseStatusException(HttpStatus.CONFLICT);
    }

    @Transactional
    public Snapshot save(String subject, Snapshot next) {
        var row = current(subject);
        if (row.snapshot.revision != next.revision) throw conflict();
        var seen = new HashSet<String>();
        for (Stop stop : java.util.stream.Stream.concat(next.state.line.stream(), next.state.trips.stream()).toList()) {
            if (stop.cityId() == null || stop.end().isBefore(stop.start()) || !seen.add(stop.id()))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (next.state.visas != null) {
            var seenVisas = new HashSet<String>();
            for (Authorization visa : next.state.visas) {
                if (!seenVisas.add(visa.id()))
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        }
        // 新增逐站设置与行程同事务保存，沿用原有版本冲突检测。
        String payload = json.writeValueAsString(next.state);
        if (payload.length() > 1000000) throw new ResponseStatusException(HttpStatus.CONTENT_TOO_LARGE);
        long revision = next.revision + 1;
        if (next.revision == 0) {
            try {
                db.update("insert into workspace(subject,owner_id,revision,payload) values(?,?,?,?)",
                    subject, row.owner, revision, payload);
            } catch (DuplicateKeyException collision) {
                throw conflict();
            }
        } else if (db.update("update workspace set revision=?,payload=? where subject=? and revision=?",
            revision, payload, subject, next.revision) != 1) throw conflict();
        var previous = row.snapshot.state;
        if (previous!=null && !previous.line.equals(next.state.line)) {
            for(var s:previous.line) if(next.state.line.stream().noneMatch(t->t.id().equals(s.id()) && t.cityId().equals(s.cityId())))
                db.update("delete from trip_task where subject=? and stop_id=?",subject,s.id());
        }
        if (next.state.reminders && (previous == null || !previous.reminders || !previous.line.equals(next.state.line))
                || !next.state.reminders && previous != null && previous.reminders) {
            LocalDate departure = next.state.reminders ? next.state.line.stream()
                .filter(s -> s.recorded() == null && (s.reminderDays()==null || s.reminderDays()>0) && !s.start().isBefore(LocalDate.now(ZoneOffset.UTC)))
                .map(Stop::start).min(LocalDate::compareTo).orElse(null) : null;
            outbox.append(row.owner, revision, departure);
        }
        return new Snapshot(revision, next.state);
    }
}
