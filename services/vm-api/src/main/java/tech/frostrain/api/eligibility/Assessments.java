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

@Service
public record Assessments(WorkspaceService workspaces, JdbcTemplate db, JsonMapper json, Publication publication) {
    public record QuotaUsage(String setId, int usedDays, int maxDays, String windowKind, int windowValue, boolean hasPrior) {}
    public record Response(long revision, String publicationId, String engineVersion, Instant evaluatedAt,
                           List<Engine.Destination> results, List<String> baselineIds,
                           Map<String,Engine.Destination> itinerary,
                           List<QuotaUsage> quotas, Map<String,QuotaUsage> stopQuotas) {}
    private record Document(String id,String type,String issuer) {}
    private static final List<Document> PROFILES = List.of(new Document("passport-cn","ordinary","CN"),
        new Document("passport-hk","hksar","HK"),new Document("permit","hkmo","CN"));
    private static final String PRIMARY = "traveler-primary";

    private record Group(Stop first, LocalDate start, LocalDate end, List<Stop> visits) {}
    private List<Group> groups(List<Stop> stops) {
        var groups = new LinkedHashMap<String,Group>();
        for (var stop : stops) {
            String baseKey = stop.entryId()==null || stop.entryId().isEmpty() ? stop.id() : stop.entryId();
            String key = stop.tripId()==null || stop.tripId().isEmpty() ? baseKey : stop.tripId() + ":" + baseKey;
            var g = groups.getOrDefault(key,new Group(stop,stop.start(),stop.end(),new ArrayList<>()));
            g.visits.add(stop);
            groups.put(key,new Group(g.first,stop.start().isBefore(g.start) ? stop.start() : g.start,
                stop.end().isAfter(g.end) ? stop.end() : g.end,g.visits));
        }
        return new ArrayList<>(groups.values());
    }

    private ObjectNode stay(Group group, String document, String status) {
        return json.createObjectNode().put("id",group.first.id()).put("travelerId",PRIMARY)
            .put("jurisdictionId",group.first.code()).put("documentId",document)
            .put("entryOn",group.start.toString()).put("exitOn",group.end.toString())
            .put("kind","visit").put("status",status);
    }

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

    private ObjectNode archive(String owner, State state, LocalDate today) {
        var legacy = db.query("select archive from legacy_archive where subject=?",
            (rs,i)->json.readTree(rs.getString(1)),owner).stream().findFirst().orElseGet(json::createObjectNode);
        var archive = json.createObjectNode();
        if (legacy.has("travelers")) archive.set("travelers",legacy.get("travelers"));
        else archive.putArray("travelers").addObject().put("id",PRIMARY).putNull("birthOn").putArray("nationalityIds").add("CN");
        var docs = archive.putArray("documents");
        for (var profile : PROFILES) {
            if (!state.query().ids().contains(profile.id)) continue;
            var d = json.createObjectNode().put("id",profile.id).put("travelerId",PRIMARY)
                .put("typeId",profile.type).put("issuerId",profile.issuer).put("state","active")
                .putNull("issuedOn").putNull("validFrom");
            for (var old : legacy.path("documents")) if (profile.id.equals(Rules.id(old))) d = (ObjectNode)old;
            docs.add(d.put("validUntil",state.query().expires().get(profile.id).toString()));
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

    public Response evaluate(String owner, long revision) {
        var snapshot = workspaces.load(owner);
        if (revision!=snapshot.revision()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        var state = snapshot.state();
        if (state==null || state.query().expires()==null || !state.query().expires().keySet().containsAll(state.query().ids()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var engine = publication.engine();
        var clock = Instant.now();
        var today = clock.atZone(ZoneId.of("Asia/Shanghai")).toLocalDate();
        var archive = archive(owner,state,today);
        var ids = state.query().ids();
        var results = engine.evaluate(archive,engine.destinations(),ids,Engine.Mode.MAP,today);
        var baseline = results;
        if (!archive.get("authorizations").isEmpty()) {
            var bare = archive.deepCopy();
            bare.putArray("authorizations");
            baseline = engine.evaluate(bare,engine.destinations(),ids,Engine.Mode.MAP,today);
        }
        var reachable = baseline.stream().filter(r->r.suggestedPathId()!=null).map(Engine.Destination::destinationId).toList();

        var quotas = new ArrayList<QuotaUsage>();
        var actualStays = (ArrayNode) archive.get("stays");
        for (var spec : publication.quotaSpecs().values()) {
            var usage = measureQuota(spec, actualStays, null, today);
            if (usage.usedDays() > 0) quotas.add(usage);
        }

        Map<String,Engine.Destination> itinerary = new LinkedHashMap<>();
        Map<String,QuotaUsage> stopQuotas = new LinkedHashMap<>();
        var trip = (ObjectNode)archive.get("preferences").get("trip");
        var history = (ArrayNode)archive.get("stays");
        var plannedGroups = groups(state.line());
        plannedGroups.sort(Comparator.comparing(Group::start));
        for (var g : plannedGroups) {
            if (g.first.recorded()!=null) continue;
            trip.put("entryOn",g.start.toString()).put("exitOn",g.end.toString()).put("purposeId","tourism");
            var row = engine.evaluate(archive,List.of(g.first.code()),ids,Engine.Mode.MAP,today).getFirst();
            var quotaSpec = publication.quotaForDestination(g.first.code());
            QuotaUsage quotaUsage = quotaSpec == null ? null : measureQuota(quotaSpec, history, g.start, g.end);
            for (var visit : g.visits) {
                itinerary.put(visit.id(),row);
                if (quotaUsage != null) stopQuotas.put(visit.id(), quotaUsage);
            }
            // Always accumulate prior planned stay days for subsequent quota checks,
            // while only consuming an authorization entry when a path actually uses it.
            String docId = ids.getFirst();
            String authorization = null;
            if (row.suggestedPathId()!=null) {
                var path = row.paths().stream().filter(p -> row.suggestedPathId().equals(p.get("id"))).findFirst().orElseThrow();
                docId = (String)path.get("documentId");
                authorization = (String)path.get("authorizationId");
            }
            history.add(stay(g, docId, "actual")
                .put("authorizationId", authorization)
                .put("usesAuthorizationEntry", authorization!=null));
        }
        return new Response(revision,publication.version(),"2.0",clock,results,reachable,itinerary,quotas,stopQuotas);
    }
}
