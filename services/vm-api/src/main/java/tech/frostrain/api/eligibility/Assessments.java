package tech.frostrain.api.eligibility;

import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.api.policy.Publication;
import tech.frostrain.api.travel.Stop;
import tech.frostrain.api.workspace.WorkspaceService;
import tech.frostrain.api.workspace.WorkspaceService.State;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

@Service
public record Assessments(WorkspaceService workspaces, JdbcTemplate db, JsonMapper json, Publication publication) {
    public record Response(long revision, String publicationId, String engineVersion, Instant evaluatedAt,
                           List<Engine.Destination> results, List<String> baselineIds,
                           Map<String,Engine.Destination> itinerary) {}
    private record Document(String id,String type,String issuer) {}
    private static final List<Document> PROFILES = List.of(new Document("passport-cn","ordinary","CN"),
        new Document("passport-hk","hksar","HK"),new Document("permit","hkmo","CN"));
    private static final String PRIMARY = "traveler-primary";

    private record Group(Stop first, LocalDate start, LocalDate end, List<Stop> visits) {}
    private Collection<Group> groups(List<Stop> stops) {
        var groups = new LinkedHashMap<String,Group>();
        for (var stop : stops) {
            String key = stop.entryId()==null || stop.entryId().isEmpty() ? stop.id() : stop.entryId();
            var g = groups.getOrDefault(key,new Group(stop,stop.start(),stop.end(),new ArrayList<>()));
            g.visits.add(stop);
            groups.put(key,new Group(g.first,stop.start().isBefore(g.start) ? stop.start() : g.start,
                stop.end().isAfter(g.end) ? stop.end() : g.end,g.visits));
        }
        return groups.values();
    }

    private ObjectNode stay(Group group, String document, String status) {
        return json.createObjectNode().put("id",group.first.id()).put("travelerId",PRIMARY)
            .put("jurisdictionId",group.first.code()).put("documentId",document)
            .put("entryOn",group.start.toString()).put("exitOn",group.end.toString())
            .put("kind","visit").put("status",status);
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
        for (var a : legacy.path("authorizations")) auth.add(a);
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
        Map<String,Engine.Destination> itinerary = new LinkedHashMap<>();
        var trip = (ObjectNode)archive.get("preferences").get("trip");
        var history = (tools.jackson.databind.node.ArrayNode)archive.get("stays");
        for (var g : groups(state.line())) {
            if (g.first.recorded()!=null) continue;
            trip.put("entryOn",g.start.toString()).put("exitOn",g.end.toString()).put("purposeId","tourism");
            var row = engine.evaluate(archive,List.of(g.first.code()),ids,Engine.Mode.MAP,today).getFirst();
            for (var visit : g.visits) itinerary.put(visit.id(),row);
            if (row.suggestedPathId()!=null) {
                var path = row.paths().stream().filter(p -> row.suggestedPathId().equals(p.get("id"))).findFirst().orElseThrow();
                String authorization = (String)path.get("authorizationId");
                history.add(stay(g,(String)path.get("documentId"),"actual").put("authorizationId",authorization)
                    .put("usesAuthorizationEntry",authorization!=null));
            }
        }
        return new Response(revision,publication.version(),"2.0",clock,results,reachable,itinerary);
    }
}
