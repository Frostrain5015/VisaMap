package tech.frostrain.api.eligibility;

import java.time.*;
import java.util.*;
import tools.jackson.databind.JsonNode;
import static tech.frostrain.api.eligibility.Rules.*;

/** Immutable route index, shared across requests. Per-trip evaluation has no shared mutable state. */
public final class Engine {
    public enum Mode { MAP, SPECIFIC, NON_TOURISM }
    public record Destination(String destinationId, List<Map<String,Object>> paths, String suggestedPathId) {}
    private static final List<String> OTHER = List.of("business","study","work","residence","family","transit","other");
    private final Map<String,JsonNode> sets = new HashMap<>();
    private final Map<String,String> issuers = new HashMap<>();
    private final Map<String,List<JsonNode>> routes = new HashMap<>();
    private final List<String> destinations = new ArrayList<>();

    public Engine(JsonNode bundle) {
        for (var s : bundle.required("territorySets")) sets.put(id(s),s.get("members"));
        for (var d : bundle.required("documentTypes")) issuers.put(id(d),str(d,"issuerId"));
        for (var d : bundle.required("destinations")) destinations.add(id(d));
        for (var r : bundle.required("routes"))
            routes.computeIfAbsent(str(r,"documentTypeId")+":"+str(r,"destinationId"),k->new ArrayList<>()).add(r);
        if (destinations.isEmpty() || routes.isEmpty()) throw new IllegalArgumentException("Empty policy publication");
    }
    public List<String> destinations() { return List.copyOf(destinations); }

    public List<Destination> evaluate(JsonNode archive, List<String> targets, List<String> documents,
                                      Mode mode, LocalDate today) {
        var pref = archive.get("preferences");
        var trip = pref.get("trip");
        String purpose = str(trip,"purposeId");
        var purposes = mode==Mode.NON_TOURISM || mode==Mode.MAP && "other".equals(purpose) ? OTHER : List.of(purpose);
        var selected = new ArrayList<JsonNode>();
        for (var d : archive.get("documents")) if (documents.contains(id(d))) selected.add(d);
        if (mode!=Mode.MAP && (selected.size()!=documents.size() || !destinations.containsAll(targets)))
            throw new IllegalArgumentException("Invalid account selection");
        Map<String,JsonNode> travelers = new HashMap<>();
        for (var t : archive.get("travelers")) travelers.put(id(t),t);
        var results = new ArrayList<Destination>();
        for (String dest : targets) {
            var paths = new ArrayList<Map<String,Object>>();
            for (String p : purposes) for (var d : selected) {
                var traveler = travelers.get(str(d,"travelerId"));
                if (traveler==null) continue;
                int start = paths.size();
                var indexed = routes.getOrDefault(str(d,"typeId")+":"+dest,List.of());
                // Respect the supplied publication order (catalog order for maps, SQL order for scoped queries).
                for (var r : indexed) {
                    if (!r.get("nationalityIds").isEmpty() && r.get("nationalityIds").valueStream()
                            .noneMatch(n -> has(traveler.get("nationalityIds"),n.asString()))) continue;
                    var candidates = new ArrayList<JsonNode>();
                    boolean held = false;
                    for (var a : archive.get("authorizations")) {
                        if (id(d).equals(str(a,"boundDocumentId")) && has(r.get("authorizationTypeIds"),str(a,"typeId"))
                                && !"archived".equals(str(a,"state")) && !"demo".equals(str(a,"state"))) {
                            held = true;
                            if (id(traveler).equals(str(a,"travelerId"))) candidates.add(a);
                        }
                    }
                    if (!has(r.get("purposeIds"),p) && !(held && "held_authorization".equals(str(r,"kind")))) continue;
                    if (candidates.isEmpty()) candidates.add(null);
                    for (var a : candidates) {
                        var rules = new Rules(archive,traveler,d,a,r,p,date(trip,"entryOn"),date(trip,"exitOn"),today,sets);
                        boolean enabled = a==null || flag(pref,"includeAuthorizations") || mode==Mode.MAP && !"tourism".equals(p);
                        paths.add(path(rules,enabled));
                    }
                }
                if (start==paths.size()) paths.add(uncovered(dest,id(d),p));
            }
            String suggested = paths.stream().filter(x -> Boolean.TRUE.equals(x.get("enabled")) && "eligible".equals(x.get("state")))
                .map(x -> (String)x.get("id")).findFirst().orElse(mode==Mode.MAP || paths.isEmpty() ? null : (String)paths.getFirst().get("id"));
            results.add(new Destination(dest,paths,suggested));
        }
        return results;
    }

    private static Map<String,Object> uncovered(String dest, String doc, String purpose) {
        var path = new LinkedHashMap<String,Object>();
        path.put("id","uncovered:"+doc+":"+dest+":"+purpose);
        path.put("destinationId",dest);
        path.put("purposeId",purpose);
        path.put("routeId","uncovered:"+dest);
        path.put("documentId",doc);
        path.put("authorizationId",null);
        path.put("requiredAuthorizationTypeIds",List.of());
        path.put("kind","advance_application");
        path.put("state",UNKNOWN);
        path.put("mapStatus",UNKNOWN);
        path.put("enabled",true);
        path.put("conditions",List.of());
        path.put("notes",List.of(Map.of("text","暂无该证件与入境目的的规则数据。","target","path")));
        path.put("coverage","uncovered");
        path.put("sourceIds",List.of());
        return path;
    }

    private Map<String,Object> path(Rules rules, boolean enabled) {
        var route = rules.route();
        var doc = rules.document();
        var auth = rules.auth();
        var result = rules.evaluate(route.get("expression"));
        String state = result.state(), coverage = str(route,"coverage"), kind = str(route,"kind");
        var conditions = new ArrayList<>(result.conditions());
        if (!Objects.equals(issuers.get(str(doc,"typeId")),str(doc,"issuerId"))) {
            state = FAIL;
            conditions.addFirst(Map.of("code","document.identity","state",FAIL,"message","旅行证件类型与签发方不匹配，请修正证件记录。",
                "target",Map.of("kind","document","id",id(doc)),"sourceIds",List.of()));
        }
        if ("partial".equals(coverage))
            conditions.add(Map.of("code","policy.coverage","state",UNKNOWN,"message","该地区入境细则尚未完成核对。",
                "target",Map.of("kind","path","id",id(route)),"sourceIds",route.get("sourceIds")));
        String status;
        if (NA.equals(state)) status = NA;
        else if ("uncovered".equals(coverage) || "conflict".equals(coverage)) status = UNKNOWN;
        else if (auth==null && !route.get("authorizationTypeIds").isEmpty()) status = "required_action";
        else if (PASS.equals(state)) status = "arrival".equals(kind) || "advance_application".equals(kind) ?
            "required_action" : "partial".equals(coverage) ? "conditionally_available" : "eligible";
        else status = UNKNOWN.equals(state) ? "conditionally_available" : NA;
        var path = new LinkedHashMap<String,Object>();
        for (String key : List.of("destinationId","kind","mapStatus","notes","coverage","sourceIds","credentialRequirement"))
            if (route.hasNonNull(key)) path.put(key,route.get(key));
        path.put("id",id(route)+":"+id(doc)+":"+(auth==null ? "document" : id(auth))+":"+rules.purpose());
        path.put("purposeId",rules.purpose());
        path.put("routeId",id(route));
        path.put("documentId",id(doc));
        path.put("authorizationId",id(auth));
        path.put("requiredAuthorizationTypeIds",auth==null ? route.get("authorizationTypeIds") : List.of());
        path.put("state",status);
        path.put("enabled",enabled);
        path.put("conditions",conditions);
        return path;
    }
}
