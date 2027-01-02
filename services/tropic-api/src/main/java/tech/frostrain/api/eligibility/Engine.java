/** 资格评估核心引擎：按策略包遍历各国入境路径，执行规则树求值并选出最佳推荐路径 */
package tech.frostrain.api.eligibility;

import java.time.*;
import java.util.*;
import tools.jackson.databind.JsonNode;
import static tech.frostrain.api.eligibility.Rules.*;

/**
 * 不可变的签证与入境资格策略引擎。
 * 启动时从政策发布包（policy bundle）构建只读路由索引，跨请求安全共享；
 * 单次行程评估过程无共享可变状态。
 */
public final class Engine {
    /** 评估模式：MAP（地图全量概览）、SPECIFIC（指定目的地精确查询）、NON_TOURISM（非旅游目的展开评估）。 */
    public enum Mode { MAP, SPECIFIC, NON_TOURISM }
    /** 单个目的地的评估结果，包含全部候选入境路径及推荐路径 ID。 */
    public record Destination(String destinationId, List<Map<String,Object>> paths, String suggestedPathId) {}
    /** 当目的为“其他”或非旅游模式时展开评估的全部非旅游入境目的列表。 */
    private static final List<String> OTHER = List.of("business","study","work","residence","family","transit","other");
    /** 地区集合索引（territorySetId -> 成员目的地代码列表），用于申根等共享配额区域。 */
    private final Map<String,JsonNode> sets = new HashMap<>();
    /** 证件类型默认签发方映射（documentTypeId -> issuerId），用于校验旅行证件与签发方一致性。 */
    private final Map<String,String> issuers = new HashMap<>();
    /** 路由复合索引，键为 "documentTypeId:destinationId"，保持政策发布包原始优先级顺序。 */
    private final Map<String,List<JsonNode>> routes = new HashMap<>();
    /** 政策发布包覆盖的全部目的地 ID 列表。 */
    private final List<String> destinations = new ArrayList<>();

    /**
     * 根据政策发布包 JSON 初始化不可变内存索引。
     * 若目的地或路由为空则直接拒绝启动，避免加载残缺政策数据。
     */
    public Engine(JsonNode bundle) {
        for (var s : bundle.required("territorySets")) sets.put(id(s),s.get("members"));
        for (var d : bundle.required("documentTypes")) issuers.put(id(d),str(d,"issuerId"));
        for (var d : bundle.required("destinations")) destinations.add(id(d));
        for (var r : bundle.required("routes"))
            routes.computeIfAbsent(str(r,"documentTypeId")+":"+str(r,"destinationId"),k->new ArrayList<>()).add(r);
        if (destinations.isEmpty() || routes.isEmpty()) throw new IllegalArgumentException("Empty policy publication");
    }
    /** 返回不可变的目的地代码列表副本。 */
    public List<String> destinations() { return List.copyOf(destinations); }

    /**
     * 对指定目标目的地与选中旅行证件执行批量入境资格评估。
     *
     * @param archive   包含旅客、证件、已持授权（签证）、确认事实、历史停留及偏好行程的完整档案 JSON
     * @param targets   需要评估的目的地代码列表
     * @param documents 本次参与评估的旅行证件 ID 列表
     * @param mode      评估模式（MAP / SPECIFIC / NON_TOURISM）
     * @param today     当前业务基准日期（通常为 Asia/Shanghai 当日）
     * @return 每个目的地的评估路径集合与首选推荐路径
     */
    public List<Destination> evaluate(JsonNode archive, List<String> targets, List<String> documents,
                                      Mode mode, LocalDate today) {
        boolean assistant=flag(archive,"assistant");
        var pref = archive.get("preferences");
        var trip = pref.get("trip");
        String purpose = str(trip,"purposeId");
        // 非旅游模式或地图模式下选择 "other" 时，展开所有非旅游目的逐一评估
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
                // 严格保持政策发布包给定的路由顺序（地图使用目录顺序，范围查询使用 SQL 顺序）
                for (var r : indexed) {
                    // 若路由限定了国籍列表，则旅客必须至少匹配其中一个国籍
                    if (!r.get("nationalityIds").isEmpty() && r.get("nationalityIds").valueStream()
                            .noneMatch(n -> has(traveler.get("nationalityIds"),n.asString()))) continue;
                    // 筛选绑定到当前证件且类型匹配、状态非归档/非演示的已有授权（签证/签注）
                    var candidates = new ArrayList<JsonNode>();
                    boolean held = false;
                    for (var a : archive.get("authorizations")) {
                        if (id(d).equals(str(a,"boundDocumentId")) && has(r.get("authorizationTypeIds"),str(a,"typeId"))
                                && !"archived".equals(str(a,"state")) && !"demo".equals(str(a,"state"))) {
                            held = true;
                            if (id(traveler).equals(str(a,"travelerId"))) candidates.add(a);
                        }
                    }
                    // 目的不匹配时跳过，但若为 held_authorization 类型路由且旅客已持有对应授权则保留评估
                    if (!has(r.get("purposeIds"),p) && !(held && "held_authorization".equals(str(r,"kind")))) continue;
                    // 未持有匹配授权时以 null 占位，使引擎能产出“需要办理/缺授权”路径
                    if (candidates.isEmpty()) candidates.add(null);
                    for (var a : candidates) {
                        var rules = new Rules(archive,traveler,d,a,r,p,date(trip,"entryOn"),date(trip,"exitOn"),today,sets);
                        // 若未持有授权，或用户开启了计入已有签证，或处于地图非旅游场景，则该路径启用
                        boolean enabled = a==null || flag(pref,"includeAuthorizations") || mode==Mode.MAP && !"tourism".equals(p);
                        var candidate=path(rules,enabled);
                        if(assistant){
                            // 过境事实即使曾经确认，也不能用于普通旅游或消耗本次签注。
                            boolean transit=r.path("expression").path("rules").values().stream()
                                .anyMatch(rule->Set.of("journey.hk-transit","journey.mo-transit").contains(rule.path("code").asString("")));
                            if(transit && !"transit".equals(p) || !has(r.get("purposeIds"),p)){
                                candidate.put("state",NA);
                                candidate.put("reason",transit?"仅适用于符合续程条件的过境，不适用于旅游":"入境目的不匹配");
                            }
                        }
                        paths.add(candidate);
                    }
                }
                // 若当前证件+目的组合未命中任何路由，则生成一条未覆盖占位路径
                if (!assistant && start==paths.size()) paths.add(uncovered(dest,id(d),p));
            }
            // 选择第一条启用且状态为 eligible 的路径作为推荐路径；非地图模式下若无则回退首条路径
            String suggested = paths.stream().filter(x -> Boolean.TRUE.equals(x.get("enabled")) && "eligible".equals(x.get("state")))
                .map(x -> (String)x.get("id")).findFirst().orElse(mode==Mode.MAP || paths.isEmpty() ? null : (String)paths.getFirst().get("id"));
            results.add(new Destination(dest,paths,suggested));
        }
        return results;
    }

    /** 构造“政策未覆盖”占位路径，提示该证件与目的组合暂无规则数据。 */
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

    /**
     * 对单条（路由 + 证件 + 可选授权）组合求值规则表达式，并将三值/四值规则结果映射为最终路径状态。
     * 状态映射优先级：
     * 1. 证件类型与签发方不匹配 -> 强制 FAIL 并置顶错误条件；
     * 2. 规则结果为 not_applicable -> 路径不适用；
     * 3. 政策覆盖度为 uncovered / conflict -> unknown；
     * 4. 路由要求授权但当前未持有 -> required_action；
     * 5. 规则通过（pass）-> 落地签/需提前申请归为 required_action，部分核对归为 conditionally_available，其余为 eligible；
     * 6. 规则为 unknown -> conditionally_available，规则失败（fail）-> not_applicable。
     */
    private Map<String,Object> path(Rules rules, boolean enabled) {
        var route = rules.route();
        var doc = rules.document();
        var auth = rules.auth();
        var result = rules.evaluate(route.get("expression"));
        String state = result.state(), coverage = str(route,"coverage"), kind = str(route,"kind");
        var conditions = new ArrayList<>(result.conditions());
        // 校验旅行证件类型与签发方是否与政策定义一致
        if (!Objects.equals(issuers.get(str(doc,"typeId")),str(doc,"issuerId"))) {
            state = FAIL;
            conditions.addFirst(Map.of("code","document.identity","state",FAIL,"message","旅行证件类型与签发方不匹配，请修正证件记录。",
                "target",Map.of("kind","document","id",id(doc)),"sourceIds",List.of()));
        }
        // 部分核对的政策附加提示性 unknown 条件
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
        if(flag(rules.archive(),"assistant")){
            // 已持有效签注且仅因本次停留超期失败时，保留本人获批的天数，避免被一般办理路线掩盖。
            if(auth!=null && NA.equals(status) && conditions.stream().anyMatch(c->"stay.limit".equals(c.get("code"))&&FAIL.equals(c.get("state")))
                    && conditions.stream().allMatch(c->PASS.equals(c.get("state"))||"stay.limit".equals(c.get("code"))))
                path.put("stayExceeded",true);
            path.put("entryOn",rules.entry());
            path.put("exitOn",rules.exit());
            path.put("actualDays",rules.exit().toEpochDay()-rules.entry().toEpochDay()+1);
            String record=str(doc,"state");
            if("not_recorded".equals(record)||"missing_expiry".equals(record)){
                path.put("missingDocument",record);
                conditions.removeIf(c->"document.valid".equals(c.get("code")));
                status=UNKNOWN;
            }
        }
        for (String key : List.of("destinationId","kind","mapStatus","notes","coverage","sourceIds"))
            if (route.hasNonNull(key)) path.put(key,route.get(key));
        if ("advance_application".equals(kind) && route.hasNonNull("credentialRequirement"))
            path.put("credentialRequirement",route.get("credentialRequirement"));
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
