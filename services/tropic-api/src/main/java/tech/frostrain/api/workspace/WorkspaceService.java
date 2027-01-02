/** 工作区持久化服务：核心档案采用 revision 乐观锁强一致保护，高频收藏夹采用 workspace_favorite 细粒度无锁冲突表独立读写 */
package tech.frostrain.api.workspace;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.api.eligibility.Confirmation;
import tech.frostrain.api.gateway.WorkerClients.Notifications;
import tech.frostrain.api.notification.Outbox;
import tech.frostrain.api.travel.Journey;
import tech.frostrain.api.travel.Stop;
import tech.frostrain.api.wallet.Authorization;
import tech.frostrain.api.wallet.Selection;
import tech.frostrain.contracts.Messages.Inbox;
import tools.jackson.databind.json.JsonMapper;

@Service
public class WorkspaceService {
    private static final int MAX_FAVORITES = 500;

    public record State(
        @Valid @NotNull Selection query,
        @NotNull @Size(max=500) List<@NotNull @Valid Confirmation> facts,
        @NotNull @Size(max=8) List<@NotBlank @Size(max=30) String> tools,
        @NotNull @Size(max=300) List<@NotNull @Valid Stop> line,
        @NotNull @Size(max=2000) List<@NotNull @Valid Stop> trips,
        @NotNull @Size(max=500) List<@NotBlank @Size(max=200) String> favs,
        boolean reminders,
        @Size(max=100) List<@NotNull @Valid Journey> journeys,
        @Size(max=100) List<@NotNull @Valid Authorization> visas,
        @Positive Long homeCityId
    ) {}

    public record Snapshot(@Min(0) long revision, @NotNull @Valid State state) {}
    public record FavoritePatch(@NotBlank @Size(max=200) String item, boolean starred) {}
    public record FavoritesView(List<String> favs) {}

    /** 助手只替换明确变更的字段，其余档案保持当前版本。 */
    public static State plan(State s, List<Stop> line, List<Stop> trips, List<Journey> journeys, List<String> favs) {
        return new State(
            s.query, s.facts, s.tools, line, trips, favs,
            line.stream().anyMatch(t -> t.recorded() == null && t.reminderDays() != null && t.reminderDays() > 0
                || t.reminderDays() == null && s.reminders),
            journeys, s.visas, s.homeCityId
        );
    }

    private static State withFavs(State s, List<String> favs) {
        return s == null ? null : new State(
            s.query, s.facts, s.tools, s.line, s.trips, favs,
            s.reminders, s.journeys, s.visas, s.homeCityId
        );
    }

    private record Stored(String owner, Snapshot snapshot, boolean favsMigrated) {}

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

    private List<String> queryFavorites(String subject) {
        return db.query(
            "select item_key from workspace_favorite where subject=? order by sort_order asc, created_at asc",
            (rs, i) -> rs.getString(1),
            subject
        );
    }

    private void seedFavorites(String subject, List<String> items) {
        if (items == null || items.isEmpty()) return;
        long now = System.currentTimeMillis();
        int idx = 0;
        Set<String> seen = new LinkedHashSet<>();
        for (String item : items) {
            if (item == null || item.isBlank() || item.length() > 200 || !seen.add(item)) continue;
            if (idx >= MAX_FAVORITES) break;
            db.update(
                "insert into workspace_favorite(subject,item_key,sort_order,created_at) values(?,?,?,?) on conflict do nothing",
                subject, item, idx++, now
            );
        }
    }

    private Stored current(String subject) {
        Stored row = db.query(
            "select owner_id, revision, payload, favs_migrated from workspace where subject=?",
            (rs, i) -> new Stored(
                rs.getString("owner_id"),
                new Snapshot(rs.getLong("revision"), json.readValue(rs.getString("payload"), State.class)),
                rs.getBoolean("favs_migrated")
            ),
            subject
        ).stream().findFirst().orElse(null);

        if (row == null) {
            List<String> earlyFavs = queryFavorites(subject);
            return new Stored(UUID.randomUUID().toString(), new Snapshot(0, null), !earlyFavs.isEmpty());
        }
        if (!row.favsMigrated && row.snapshot.state != null) {
            seedFavorites(subject, row.snapshot.state.favs);
            db.update("update workspace set favs_migrated=true where subject=?", subject);
        }
        List<String> authoritativeFavs = queryFavorites(subject);
        return new Stored(
            row.owner,
            new Snapshot(row.snapshot.revision, withFavs(row.snapshot.state, authoritativeFavs)),
            true
        );
    }

    public Snapshot load(String subject) {
        return current(subject).snapshot();
    }

    /** 新账号可直接生成缺省档案，只有正式保存或授权写入时才落库。 */
    public Snapshot forPlanning(String subject) {
        var saved = load(subject);
        if (saved.state() != null) return saved;
        var today = LocalDate.now(java.time.ZoneId.of("Asia/Shanghai"));
        var query = new Selection(
            List.of("id-cn", "passport-cn"), Map.of(), true,
            new Selection.Dates(today.plusDays(1), today.plusDays(7), "tourism")
        );
        List<String> favs = queryFavorites(subject);
        return new Snapshot(0, new State(query, List.of(), List.of(), List.of(), List.of(), favs, false, List.of(), List.of(), null));
    }

    /**
     * 细粒度收藏夹单点增删：直接操作 workspace_favorite 关系表，不递增 workspace.revision，
     * 彻底避免收藏景点与多端行程编辑或 MCP 行程写入之间产生 409 版本冲突。
     */
    @Transactional
    public List<String> setFavorite(String subject, String itemKey, boolean starred) {
        String key = itemKey == null ? "" : itemKey.strip();
        if (key.isEmpty() || key.length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        // 确保首次迁移已完成
        current(subject);
        if (!starred) {
            db.update("delete from workspace_favorite where subject=? and item_key=?", subject, key);
        } else {
            boolean exists = Boolean.TRUE.equals(db.queryForObject(
                "select exists(select 1 from workspace_favorite where subject=? and item_key=?)",
                Boolean.class, subject, key
            ));
            if (!exists) {
                Integer count = db.queryForObject(
                    "select count(*) from workspace_favorite where subject=?",
                    Integer.class, subject
                );
                if (count != null && count >= MAX_FAVORITES) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "收藏已满");
                }
                Integer maxOrder = db.queryForObject(
                    "select coalesce(max(sort_order), -1) from workspace_favorite where subject=?",
                    Integer.class, subject
                );
                db.update(
                    "insert into workspace_favorite(subject,item_key,sort_order,created_at) values(?,?,?,?) on conflict do nothing",
                    subject, key, (maxOrder == null ? 0 : maxOrder + 1), System.currentTimeMillis()
                );
            }
        }
        return queryFavorites(subject);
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
        if (next.revision == 0 && next.state.favs != null && !next.state.favs.isEmpty()) {
            seedFavorites(subject, next.state.favs);
        }
        List<String> authoritativeFavs = queryFavorites(subject);
        State mergedState = withFavs(next.state, authoritativeFavs);
        String payload = json.writeValueAsString(mergedState);
        if (payload.length() > 1000000) throw new ResponseStatusException(HttpStatus.CONTENT_TOO_LARGE);
        long revision = next.revision + 1;
        if (next.revision == 0) {
            try {
                db.update(
                    "insert into workspace(subject,owner_id,revision,payload,favs_migrated) values(?,?,?,?,true)",
                    subject, row.owner, revision, payload
                );
            } catch (DuplicateKeyException collision) {
                throw conflict();
            }
        } else if (db.update(
                "update workspace set revision=?,payload=?,favs_migrated=true where subject=? and revision=?",
                revision, payload, subject, next.revision) != 1) {
            throw conflict();
        }
        var previous = row.snapshot.state;
        if (previous != null && !previous.line.equals(mergedState.line)) {
            for (var s : previous.line) {
                if (mergedState.line.stream().noneMatch(t -> t.id().equals(s.id()) && t.cityId().equals(s.cityId()))) {
                    db.update("delete from trip_task where subject=? and stop_id=?", subject, s.id());
                }
            }
        }
        if (mergedState.reminders && (previous == null || !previous.reminders || !previous.line.equals(mergedState.line))
                || !mergedState.reminders && previous != null && previous.reminders) {
            LocalDate departure = mergedState.reminders ? mergedState.line.stream()
                .filter(s -> s.recorded() == null && (s.reminderDays() == null || s.reminderDays() > 0)
                    && !s.start().isBefore(LocalDate.now(ZoneOffset.UTC)))
                .map(Stop::start).min(LocalDate::compareTo).orElse(null) : null;
            outbox.append(row.owner, revision, departure);
        }
        return new Snapshot(revision, mergedState);
    }
}
