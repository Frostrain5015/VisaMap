/** 工作区资格评估编排服务：合并用户证件、签证与行程分段，调用核心规则引擎并输出滚动停留额度 */
package tech.frostrain.api.eligibility;

import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.api.policy.Publication;
import tech.frostrain.api.policy.Publication.QuotaSpec;
import tech.frostrain.api.travel.Stop;
import tech.frostrain.api.wallet.Authorization;
import tech.frostrain.api.workspace.WorkspaceService;
import tech.frostrain.api.workspace.WorkspaceService.State;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * 签证资格综合评估服务。
 * 负责将用户工作区状态（证件、签证钱包、行程路线、历史出行与确认事实）组装为规则引擎档案，
 * 并统一产出全球地图可达性、无签证基线可达性、区域累计配额占用以及规划行程逐站顺序模拟结果。
 */
@Service
public record Assessments(WorkspaceService workspaces, JdbcTemplate db, JsonMapper json, Publication publication) {
    /** 单个配额集合（如申根 90/180）的当前/峰值停留占用统计。 */
    public record QuotaUsage(String setId, int usedDays, int maxDays, String windowKind, int windowValue, boolean hasPrior) {}
    /** 评估接口完整响应体（含版本号、政策版本、全量目的地结果、无签证基线、行程逐站结果与配额统计）。 */
    public record Response(long revision, String publicationId, String engineVersion, Instant evaluatedAt,
                           List<Engine.Destination> results, List<String> baselineIds,
                           Map<String,Engine.Destination> itinerary,
                           List<QuotaUsage> quotas, Map<String,QuotaUsage> stopQuotas) {}
    private record Document(String id,String type,String issuer) {}
    /** 内置支持的两种核心旅行证件画像：中国普通护照与港澳通行证。 */
    private static final List<Document> PROFILES = List.of(
        new Document("passport-cn","ordinary","CN"),
        new Document("permit","hkmo","CN"));
    private static final String PRIMARY = "traveler-primary";

    // ==================== 行程站点归组与档案构造 ====================

    /** 归属于同一次入境（entryId）的站点聚合组，合并起止日期以还原完整停留跨度。 */
    private record Group(Stop first, LocalDate start, LocalDate end, List<Stop> visits) {}

    /**
     * 将平铺的站点列表按 tripId + entryId 归并为入境停留组。
     * 同一次入境下途经多个城市时，合并为最早抵达日至最晚离开日的单一连续停留，避免重复消耗入境次数。
     */
    private List<Group> groups(List<Stop> stops) {
        var groups = new LinkedHashMap<String,Group>();
        for (var stop : stops) {
            String baseKey = stop.entryId()==null || stop.entryId().isEmpty() ? stop.id() : stop.entryId();
            String key = stop.tripId()==null || stop.tripId().isEmpty() ? baseKey : stop.tripId() + ":" + baseKey;
            key = stop.code() + ":" + key;
            var g = groups.getOrDefault(key,new Group(stop,stop.start(),stop.end(),new ArrayList<>()));
            g.visits.add(stop);
            groups.put(key,new Group(g.first,stop.start().isBefore(g.start) ? stop.start() : g.start,
                stop.end().isAfter(g.end) ? stop.end() : g.end,g.visits));
        }
        return new ArrayList<>(groups.values());
    }

    /** 将归组后的停留记录转换为规则引擎识别的 stay JSON 节点。 */
    private ObjectNode stay(Group group, String document, String status) {
        return json.createObjectNode().put("id",group.first.id()).put("travelerId",PRIMARY)
            .put("jurisdictionId",group.first.code()).put("documentId",document)
            .put("entryOn",group.start.toString()).put("exitOn",group.end.toString())
            .put("kind","visit").put("status",status);
    }

    /**
     * 将用户签证钱包中的 Authorization 转换为规则引擎所需的授权节点，
     * 缺失的签发方、默认停留天数、标签及适用目的会从政策目录的授权类型定义中自动补齐。
     */
    private ObjectNode authorizationNode(Authorization visa) {
        var type = publication.authorizationType(visa.typeId());
        var def = type == null ? null : type.path("definition");
        var node = json.createObjectNode()
            .put("id", visa.id())
            .put("travelerId", PRIMARY)
            .put("boundDocumentId", visa.boundDocumentId())
            .put("typeId", visa.typeId())
            .put("destinationId", type == null ? "" : type.path("destination").asString(""))
            .put("state", "active")
            .put("usageState", "unused")
            .put("validFrom", visa.validFrom().toString())
            .put("validUntil", visa.validUntil().toString())
            .put("entryAllowance", Objects.requireNonNullElse(visa.entryAllowance(), "single"));
        String issuer = visa.issuerId();
        if ((issuer == null || issuer.isBlank()) && type != null) issuer = type.path("issuer").asString(null);
        if (issuer != null && !issuer.isBlank()) node.put("issuerId", issuer);
        else node.putNull("issuerId");
        if (visa.perEntryStayDays() != null) node.put("perEntryStayDays", visa.perEntryStayDays());
        else if (def != null && def.hasNonNull("defaultStay")) node.put("perEntryStayDays", def.path("defaultStay").asInt());
        else node.putNull("perEntryStayDays");
        if (visa.issuedOn() != null) node.put("issuedOn", visa.issuedOn().toString());
        else node.putNull("issuedOn");
        if (visa.label() != null && !visa.label().isBlank()) node.put("label", visa.label());
        else if (type != null) node.put("label", type.path("label").asString(""));
        var purposes = node.putArray("purposeIds");
        if (def != null && def.path("purposes").isArray() && !def.path("purposes").isEmpty()) {
            for (var p : def.path("purposes")) purposes.add(p.asString());
        } else {
            purposes.add("tourism");
        }
        return node;
    }

    /** 返回实际历史中已用的签证 ID，不含未来推演。 */
    public JsonNode authorizations(String owner,State state){
        return archive(owner,state,LocalDate.now(ZoneId.of("Asia/Shanghai"))).path("authorizations");
    }
    public Set<String> usedVisas(String owner,State state){
        var today=LocalDate.now(ZoneId.of("Asia/Shanghai"));
        var used=new HashSet<String>();
        for(var s:archive(owner,state,today).path("stays"))
            if(s.hasNonNull("authorizationId")&&s.path("usesAuthorizationEntry").asBoolean(false)
                &&!"planned".equals(s.path("status").asString())&&!Rules.date(s,"entryOn").isAfter(today))
                used.add(s.get("authorizationId").asString());
        return used;
    }

    /**
     * 组装规则引擎输入档案（archive JSON），并兼容合并旧版 legacy_archive 表中残留的旅客、证件、授权、事实与停留元数据。
     * 新工作区中的签证记录优先于旧档案同 ID 记录；历史停留按是否晚于 today 区分 planned 与 actual。
     */
    private ObjectNode archive(String owner, State state, LocalDate today) {
        var legacy = db.query("select archive from legacy_archive where subject=?",
            (rs,i)->json.readTree(rs.getString(1)),owner).stream().findFirst().orElseGet(json::createObjectNode);
        var archive = json.createObjectNode();
        if (legacy.has("travelers")) archive.set("travelers",legacy.get("travelers"));
        else archive.putArray("travelers").addObject().put("id",PRIMARY).putNull("birthOn").putArray("nationalityIds").add("CN");
        var docs = archive.putArray("documents");
        for (var profile : PROFILES) {
            if (!state.query().ids().contains(profile.id)) continue;
            var expiry = state.query().expires() == null ? null : state.query().expires().get(profile.id);
            if (expiry == null) continue;
            var d = json.createObjectNode().put("id",profile.id).put("travelerId",PRIMARY)
                .put("typeId",profile.type).put("issuerId",profile.issuer).put("state","active")
                .putNull("issuedOn").putNull("validFrom");
            for (var old : legacy.path("documents")) if (profile.id.equals(Rules.id(old))) d = (ObjectNode)old;
            docs.add(d.put("validUntil",expiry.toString()));
        }
        var auth = archive.putArray("authorizations");
        var seenAuth = new HashSet<String>();
        if (state.visas() != null) {
            for (var visa : state.visas()) {
                auth.add(authorizationNode(visa));
                seenAuth.add(visa.id());
            }
        }
        for (var a : legacy.path("authorizations")) {
            String aid = Rules.id(a);
            if (aid == null || seenAuth.add(aid)) auth.add(a);
        }
        var facts = archive.putArray("facts");
        for (var f : legacy.path("facts")) facts.add(f);
        for (var f : state.facts()) facts.add((JsonNode)json.valueToTree(f));
        var pref = archive.putObject("preferences").put("includeAuthorizations",state.query().include());
        var trip = state.query().trip();
        pref.putObject("trip").put("purposeId",trip.purpose()).put("entryOn",trip.startsOn().toString())
            .put("exitOn",trip.endsOn().toString());
        var stays = archive.putArray("stays");
        for (var g : groups(state.trips())) {
            var s = stay(g,Objects.requireNonNullElse(g.first.doc(),"passport-cn"),g.start.isAfter(today) ? "planned" : "actual");
            for (var old : legacy.path("stays")) if (g.first.id().equals(Rules.id(old))) {
                s.put("status",Rules.str(old,"status")).put("kind",Rules.str(old,"kind"));
                s.set("authorizationId",old.get("authorizationId"));
                s.set("usesAuthorizationEntry",old.get("usesAuthorizationEntry"));
            }
            stays.add(s);
        }
        return archive;
    }

    // ==================== 配额峰值测算与主评估入口 ====================

    /**
     * 测算指定配额规则（如申根 90/180）在考核区间 [entry, exit] 内的峰值占用天数。
     * - 当 entry 为 null 时仅测算单个日期 exit（通常为 today）当天的历史已用天数。
     * - 同时记录窗口内是否存在历史停留（hasPrior），用于前端区分“首次入境”与“叠加历史停留”。
     */
    private QuotaUsage measureQuota(QuotaSpec spec, ArrayNode stays, LocalDate entry, LocalDate exit) {
        var prior = new ArrayList<StayWindow.Interval>();
        for (var s : stays) {
            if ("planned".equals(Rules.str(s, "status"))) continue;
            String jid = Rules.str(s, "jurisdictionId");
            if (jid == null || !spec.members().contains(jid)) continue;
            var sEntry = Rules.date(s, "entryOn");
            var sExit = Rules.date(s, "exitOn");
            if (sEntry != null && sExit != null)
                prior.add(new StayWindow.Interval(sEntry.toEpochDay(), sExit.toEpochDay()));
        }
        var all = new ArrayList<>(prior);
        if (entry != null && exit != null) all.add(new StayWindow.Interval(entry.toEpochDay(), exit.toEpochDay()));
        var merged = StayWindow.merge(all);
        if (merged.isEmpty()) return new QuotaUsage(spec.setId(), 0, spec.maxDays(), spec.windowKind(), spec.windowValue(), false);
        var anchor = LocalDate.ofEpochDay(merged.getFirst().start());
        var checkStart = entry != null ? entry : exit;
        var checkEnd = exit != null ? exit : entry;
        int peak = 0;
        boolean hasPrior = false;
        var priorMerged = StayWindow.merge(prior);
        for (var on = checkStart; !on.isAfter(checkEnd); on = on.plusDays(1)) {
            var from = StayWindow.windowStart(spec.windowKind(), spec.windowValue(), on, anchor);
            if (from == null) continue;
            peak = Math.max(peak, (int) StayWindow.countDays(merged, from, on));
            if (StayWindow.countDays(priorMerged, from, on) > 0) hasPrior = true;
        }
        return new QuotaUsage(spec.setId(), peak, spec.maxDays(), spec.windowKind(), spec.windowValue(), hasPrior);
    }

    /**
     * 执行完整的工作区入境资格评估。
     * 流程分为四个阶段：
     * 1. 乐观锁校验工作区 revision，筛出有效证件并构造评估档案；
     * 2. 运行全量地图评估，若用户持有签证则额外跑一次清空授权的基线评估（用于高亮签证解锁的目的地）；
     * 3. 计算截至今日各配额区域的当前已用天数；
     * 4. 将规划行程（line）按出发日排序并逐站顺序模拟：每评估完一站即将其追加为后续站点的历史停留，
     *    以精确反映多站串联行程中的累计配额消耗与单次签证入境次数消耗。
     */
    public Response evaluate(String owner, long revision) {
        var snapshot = workspaces.load(owner);
        if (revision!=snapshot.revision()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return simulate(owner,revision,snapshot.state());
    }

    /** 只读推演。调用方提供隔离的计划副本，不写入档案、历史事实或提醒发件箱。 */
    public Response simulate(String owner, long revision, State state) {
        return assess(owner,revision,state,false,"tourism");
    }

    public Response assistant(String owner,long revision,State state,String purpose){
        return assess(owner,revision,state,true,purpose);
    }

    private Response assess(String owner,long revision,State state,boolean assistant,String purpose) {
        if (state==null || !assistant && state.query().expires()==null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var ids = assistant ? PROFILES.stream().map(Document::id).toList() : PROFILES.stream().map(Document::id)
            .filter(id -> state.query().ids().contains(id) && state.query().expires().containsKey(id))
            .toList();
        var clock = Instant.now();
        if (ids.isEmpty()) {
            return new Response(revision,publication.version(),"2.0",clock,List.of(),List.of(),Map.of(),List.of(),Map.of());
        }
        var engine = publication.engine();
        var today = clock.atZone(ZoneId.of("Asia/Shanghai")).toLocalDate();
        var archive = archive(owner,state,today);
        if(assistant){
            archive.put("assistant",true);
            ((ObjectNode)archive.path("preferences").path("trip")).put("purposeId",purpose);
            // 缺失证件只展开政策要求，绝不把它当作旅客已持有的有效证件。
            var docs=(ArrayNode)archive.path("documents");
            for(var profile:PROFILES)if(docs.values().stream().noneMatch(d->profile.id.equals(Rules.id(d))))
                docs.addObject().put("id",profile.id).put("typeId",profile.type).put("issuerId",profile.issuer)
                    .put("travelerId",PRIMARY).put("state",state.query().ids().contains(profile.id)?"missing_expiry":"not_recorded");
        }
        var results = engine.evaluate(archive,engine.destinations(),ids,Engine.Mode.MAP,today);
        // 若存在已有授权，额外计算不计授权时的可达目的地列表作为无签证基线
        var baseline = results;
        if (!archive.get("authorizations").isEmpty()) {
            var bare = archive.deepCopy();
            bare.putArray("authorizations");
            baseline = engine.evaluate(bare,engine.destinations(),ids,Engine.Mode.MAP,today);
        }
        var reachable = baseline.stream().filter(r->r.suggestedPathId()!=null).map(Engine.Destination::destinationId).toList();

        // 统计截至今日有历史停留占用的区域配额
        var quotas = new ArrayList<QuotaUsage>();
        var actualStays = (ArrayNode) archive.get("stays");
        for (var spec : publication.quotaSpecs().values()) {
            var usage = measureQuota(spec, actualStays, null, today);
            if (usage.usedDays() > 0) quotas.add(usage);
        }

        // 按时间顺序逐站模拟规划行程（跳过已归档为历史记录的站点及中国大陆境内站点）
        Map<String,Engine.Destination> itinerary = new LinkedHashMap<>();
        Map<String,QuotaUsage> stopQuotas = new LinkedHashMap<>();
        var trip = (ObjectNode)archive.get("preferences").get("trip");
        var history = (ArrayNode)archive.get("stays");
        var plannedGroups = groups(state.line());
        plannedGroups.sort(Comparator.comparing(Group::start));
        for (var g : plannedGroups) {
            if (g.first.recorded()!=null || "CN".equals(g.first.code())) continue;
            trip.put("entryOn",g.start.toString()).put("exitOn",g.end.toString()).put("purposeId","tourism");
            var row = engine.evaluate(archive,List.of(g.first.code()),ids,Engine.Mode.MAP,today).getFirst();
            var quotaSpec = publication.quotaForDestination(g.first.code());
            QuotaUsage quotaUsage = quotaSpec == null ? null : measureQuota(quotaSpec, history, g.start, g.end);
            for (var visit : g.visits) {
                itinerary.put(visit.id(),row);
                if (quotaUsage != null) stopQuotas.put(visit.id(), quotaUsage);
            }
            // 始终将前置规划站点的停留天数累加到 history 中供后续配额校验，
            // 但仅当推荐路径确实使用了某张授权时才标记消耗该授权的一次入境机会
            String docId = ids.getFirst();
            String authorization = null;
            if (row.suggestedPathId()!=null) {
                var path = row.paths().stream().filter(p -> row.suggestedPathId().equals(p.get("id"))).findFirst().orElseThrow();
                docId = (String)path.get("documentId");
                authorization = (String)path.get("authorizationId");
            }
            history.add(stay(g, docId, "actual").put("simulated",true)
                .put("authorizationId", authorization)
                .put("usesAuthorizationEntry", authorization!=null));
        }
        return new Response(revision,publication.version(),"2.0",clock,results,reachable,itinerary,quotas,stopQuotas);
    }
}
