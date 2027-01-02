/** 声明式规则求值器集合：涵盖证件有效期、已有签证匹配、180 天滚动配额、政策窗口与人工确认项 */
package tech.frostrain.api.eligibility;

import java.time.LocalDate;
import java.util.*;
import tools.jackson.databind.JsonNode;

import static java.time.temporal.ChronoUnit.DAYS;

/**
 * 单条（入境路由 + 旅行证件 + 可选授权）组合的规则表达式求值器。
 * 实现基于四值逻辑（pass / fail / not_applicable / unknown）的政策 AST 解释执行；
 * 所有日期计算均按包含首尾的日历日（inclusive）语义处理。
 */
record Rules(JsonNode archive, JsonNode traveler, JsonNode document, JsonNode auth, JsonNode route,
             String purpose, LocalDate entry, LocalDate exit, LocalDate today, Map<String,JsonNode> territories) {
    /** 四值逻辑状态常量：通过、不通过、不适用、未知（待补充信息）。 */
    static final String PASS="pass", FAIL="fail", NA="not_applicable", UNKNOWN="unknown";

    // ==================== JSON 读取与四值逻辑辅助方法 ====================

    static String str(JsonNode node, String key) {
        return node == null || node.path(key).isMissingNode() || node.path(key).isNull()
            ? null : node.get(key).asString();
    }
    static String id(JsonNode node) { return str(node,"id"); }
    static boolean has(JsonNode list, String value) {
        if (list != null && value != null) for (var item : list) if (value.equals(item.asString())) return true;
        return false;
    }
    static boolean flag(JsonNode n, String key) { return n != null && n.path(key).asBoolean(false); }
    static LocalDate date(JsonNode n, String key) {
        String value = str(n,key);
        return value == null ? null : LocalDate.parse(value);
    }
    static String check(boolean yes) { return yes ? PASS : FAIL; }
    static String applicable(boolean yes) { return yes ? PASS : NA; }
    /** 四值逻辑取反：仅翻转 PASS 与 FAIL，保持 NA 与 UNKNOWN 不变。 */
    static String negate(String state) {
        return switch (state) { case PASS -> FAIL; case FAIL -> PASS; default -> state; };
    }
    /**
     * 组合多个子规则状态（四值 Kleene/适用性合并）。
     * - 全部为 NA 时结果为 NA。
     * - any=true（逻辑或）：优先 PASS > UNKNOWN > FAIL。
     * - any=false（逻辑与）：优先 FAIL > NA > UNKNOWN > PASS。
     */
    static String combine(List<String> values, boolean any) {
        if (values.stream().allMatch(NA::equals)) return NA;
        if (any) return values.contains(PASS) ? PASS : values.contains(UNKNOWN) ? UNKNOWN : FAIL;
        return values.contains(FAIL) ? FAIL : values.contains(NA) ? NA : values.contains(UNKNOWN) ? UNKNOWN : PASS;
    }

    // ==================== 事实检索与单次授权消耗判定 ====================

    private record Fact(boolean recorded, JsonNode value) {}
    private JsonNode fact(String code) { return lookupFact(code).value(); }

    /**
     * 按作用域特异度（specificity）检索旅客已确认的事实记录。
     * 匹配维度包括 documentId、authorizationId、routeId、entryOn、exitOn：
     * - 非空字段必须与当前评估上下文完全一致；
     * - 命中的非空字段越多（score 越高）优先级越高；
     * - 若同一最高得分存在两条相互矛盾的值，则视为冲突返回 null（退化为 UNKNOWN）。
     */
    private Fact lookupFact(String code) {
        String[] keys = {"documentId","authorizationId","routeId","entryOn","exitOn"};
        String[] scope = {id(document),id(auth),id(route),entry.toString(),exit.toString()};
        JsonNode value = null;
        int best = -1;
        next: for (var f : archive.path("facts")) {
            if (!code.equals(str(f,"code")) || !id(traveler).equals(str(f,"travelerId"))) continue;
            int score = 0;
            for (int i=0; i<keys.length; i++) {
                String v = str(f,keys[i]);
                if (v == null) continue;
                if (!v.equals(scope[i])) continue next;
                score++;
            }
            if (score > best) {
                best = score;
                value = f.get("value");
            } else if (score == best && !Objects.equals(value,f.get("value"))) value = null;
        }
        return new Fact(best >= 0, value);
    }

    private String confirmed(String code) {
        var answer = fact(code);
        return answer != null && answer.isBoolean() ? check(answer.asBoolean()) : UNKNOWN;
    }

    /** 检查当前授权是否已在早于本次入境（且不晚于今日）的实际停留记录中被消耗过一次入境机会。 */
    private boolean consumed() {
        for (var s : archive.path("stays")) {
            if (id(auth).equals(str(s,"authorizationId")) && id(document).equals(str(s,"documentId"))
                    && flag(s,"usesAuthorizationEntry") && !"planned".equals(str(s,"status"))
                    // 顺序推演中，较早的未来入境也会占用单次签证。真实历史仍按今日过滤。
                    && (flag(s,"simulated") || !date(s,"entryOn").isAfter(today)) && date(s,"entryOn").isBefore(entry)) return true;
        }
        return false;
    }

    // ==================== 滚动/锚定停留配额计算器 ====================

    /**
     * 针对特定地区集合（如申根区）的累计停留配额校验器。
     * 将本次行程与该地区集合内所有非 planned 历史停留合并后，在本次行程的每一天逐日滑动检查配额上限。
     */
    private final class Quota {
        final String windowKind;
        final int windowValue;
        final JsonNode window, members;
        final List<StayWindow.Interval> merged;
        LocalDate anchor;
        Quota(JsonNode r) {
            String set = str(r,"setId");
            window = r.get("window");
            windowKind = str(window,"kind");
            windowValue = "rolling".equals(windowKind) ? window.get("days").asInt() : window.path("months").asInt(0);
            members = territories.get(set);
            var intervals = new ArrayList<StayWindow.Interval>();
            intervals.add(new StayWindow.Interval(entry.toEpochDay(),exit.toEpochDay()));
            for (var s : archive.path("stays")) {
                if (!"planned".equals(str(s,"status")) && id(traveler).equals(str(s,"travelerId"))
                        && has(members,str(s,"jurisdictionId")))
                    intervals.add(new StayWindow.Interval(date(s,"entryOn").toEpochDay(),date(s,"exitOn").toEpochDay()));
            }
            // 合并重叠与相邻区间，防止同一天被重复计入停留天数
            merged = StayWindow.merge(intervals);
            // 锚定窗口模式优先采用用户录入的锚点事实，否则默认以最早停留日为锚点
            var recorded = fact("quota.anchor:" + set);
            if (recorded == null) anchor = LocalDate.ofEpochDay(merged.getFirst().start());
            else if (recorded.isString() && recorded.asString().matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
                try { anchor = LocalDate.parse(recorded.asString()); }
                catch (java.time.DateTimeException ignored) { anchor = null; }
            }
        }
        LocalDate from(LocalDate on) {
            return StayWindow.windowStart(windowKind, windowValue, on, anchor);
        }
        /**
         * 逐日检验从 entry 到 exit 每一天向前看窗口内的累计停留天数是否超过 max。
         * 若行程跨度超过 10 年（3650 天）或地区成员表缺失，为防止性能问题直接返回 UNKNOWN。
         */
        String evaluate(int max) {
            if (members == null || DAYS.between(entry,exit) > 3650) return UNKNOWN;
            for (var on=entry; !on.isAfter(exit); on=on.plusDays(1)) {
                var from = from(on);
                if (from == null) return UNKNOWN;
                if (StayWindow.countDays(merged, from, on) > max) return FAIL;
            }
            return PASS;
        }
    }

    // ==================== 条件构建与授权有效性校验 ====================

    record Result(String state, List<Map<String,Object>> conditions) {}
    private Map<String,Object> condition(String kind, String code, String state, String message, Object input) {
        var c = new LinkedHashMap<String,Object>();
        String target = kind.equals("document") ? id(document) :
            kind.equals("authorization") && auth != null ? id(auth) : id(route);
        c.put("target",Map.of("kind",kind,"id",target));
        c.put("code",code);
        c.put("state",state);
        c.put("message",message);
        c.put("sourceIds",route.get("sourceIds"));
        if (input != null) c.put("input",input);
        return c;
    }
    private Map<String,Object> authorization(String code, String state, String message) {
        return condition("authorization","authorization."+code,state,message,null);
    }
    /** 校验授权的首次入境截止日期（initialEntryDeadlineOn）与实际首次入境记录是否合规。 */
    private String firstEntry(LocalDate from, LocalDate until) {
        var deadline = date(auth,"initialEntryDeadlineOn");
        if (deadline == null) return UNKNOWN;
        if (deadline.isAfter(until) || from != null && deadline.isBefore(from)) return FAIL;
        var first = date(auth,"firstEnteredOn");
        if (first == null) return entry.isAfter(deadline) ? UNKNOWN : PASS;
        return check((from == null || !first.isBefore(from)) && !first.isAfter(deadline) && !first.isAfter(entry));
    }
    /**
     * 综合校验已有授权（签证/签注）的各项有效性条件：
     * 包括生命周期状态、起止有效期、与当前旅行证件及旅客的绑定关系、适用目的、签发方白名单、
     * 适用地区范围、入境时最小剩余有效期、签发总有效期、首次入境期限及特定资格确认。
     */
    private Result validity(JsonNode rule) {
        var c = new ArrayList<Map<String,Object>>();
        if (auth == null) c.add(authorization("present",UNKNOWN,"请录入所需类型的授权。"));
        else {
            var from = date(auth,"validFrom");
            var until = date(auth,"validUntil");
            var required = "entry".equals(str(rule,"basis")) ? entry : exit;
            c.add(authorization("lifecycle",switch (str(auth,"state")) {
                case "active" -> PASS; case "unverified" -> UNKNOWN; default -> FAIL;
            },"授权记录须处于可用状态。"));
            c.add(authorization("dates",str(auth,"typeId")==null || from==null ? UNKNOWN :
                check(!from.isAfter(entry) && !until.isBefore(required)),"授权须已生效且有效至"+required+"。"));
            c.add(authorization("binding",check(id(document).equals(str(auth,"boundDocumentId"))
                && str(document,"travelerId").equals(str(auth,"travelerId"))),"授权必须绑定当前这张旅行证件。"));
            if (flag(rule,"requirePurpose")) c.add(authorization("purpose",applicable(has(auth.get("purposeIds"),purpose)),
                "该授权须适用于本次入境目的。"));
            if (rule.hasNonNull("issuerChoices")) c.add(authorization("issuer",str(auth,"issuerId")==null ? UNKNOWN :
                check(has(rule.get("issuerChoices"),str(auth,"issuerId"))),"签发地须符合此条入境路径的要求。"));
            if (flag(rule,"scopeRequired")) c.add(authorization("scope",!auth.hasNonNull("scopeIds") ? UNKNOWN :
                applicable(has(auth.get("scopeIds"),str(route,"destinationId"))),"授权适用地区必须包含当前目的地。"));
            int min = rule.path("minRemainingMonths").asInt(0);
            if (min!=0) c.add(authorization("remaining",check(!until.isBefore(entry.plusMonths(min))),
                "入境时授权剩余有效期须不少于"+min+"个月。"));
            if (rule.has("issuedValidityMonthsMustExceed")) {
                int months = rule.get("issuedValidityMonthsMustExceed").asInt();
                var issued = date(auth,"issuedOn");
                c.add(condition("authorization","authorization.issued-validity",
                    issued==null ? UNKNOWN : check(until.isAfter(issued.plusMonths(months))),
                    "授权自签发日起的总有效期须超过"+months+"个月。",Map.of("kind","date","field","issuedOn")));
            }
            if (rule.path("initialEntryMonths").asInt(0)!=0)
                c.add(authorization("first-entry",firstEntry(from,until),"首次入境须在规定截止日期前完成。"));
            String qualifier = str(rule,"qualifierCode");
            if (qualifier!=null && !qualifier.isEmpty()) c.add(condition("authorization",qualifier,confirmed(qualifier),
                Objects.requireNonNullElse(str(rule,"qualifierMessage"),"需确认该授权满足此路径的特定资格条件。"),
                Map.of("kind","confirmation","code",qualifier)));
        }
        return new Result(combine(c.stream().map(item -> (String)item.get("state")).toList(),false),c);
    }

    // ==================== 规则表达式 AST 递归求值 ====================

    /**
     * 递归求值政策规则表达式节点（支持复合逻辑 all / any / not 及各类原子规则算子）。
     * 当 any 节点整体为 PASS 时，其余未通过分支的子条件状态会被降级为 NA，以免前端误报失败提示。
     */
    Result evaluate(JsonNode rule) {
        String op = str(rule,"op");
        if (op.equals("all") || op.equals("any")) {
            var children = new ArrayList<Result>();
            for (var child : rule.get("rules")) children.add(evaluate(child));
            boolean any = op.equals("any");
            String state = combine(children.stream().map(Result::state).toList(),any);
            var conditions = new ArrayList<Map<String,Object>>();
            for (var child : children) {
                if (any && PASS.equals(state) && !PASS.equals(child.state))
                    child.conditions.forEach(item -> item.put("state",NA));
                conditions.addAll(child.conditions);
            }
            return new Result(state,conditions);
        }
        if (op.equals("not")) {
            var child = evaluate(rule.get("rule"));
            child.conditions.forEach(item -> item.put("state",negate((String)item.get("state"))));
            return new Result(negate(child.state),child.conditions);
        }
        boolean granted = flag(rule,"useGranted");
        String kind = op.startsWith("authorization.") || granted ? "authorization" :
            op.startsWith("document.") ? "document" : "path";
        String state, message, code = op;
        Long limit = null;
        Object input = null;
        int months = rule.path("months").asInt(0), years = rule.path("years").asInt(0);
        boolean single = "single".equals(str(auth,"entryAllowance"));
        switch (op) {
            case "document.applicable" -> {
                state = applicable(!rule.hasNonNull("destinations") || has(rule.get("destinations"),str(route,"destinationId")));
                message = "该旅行证件须适用于当前目的地。";
            }
            case "document.valid" -> {
                // 校验旅行证件在入境日或离境日之后是否满足额外月/天数的有效期缓冲要求
                var required = ("entry".equals(str(rule,"from")) ? entry : exit)
                    .plusMonths(months).plusDays(rule.path("days").asInt(0));
                boolean exclusive = flag(rule,"exclusive");
                var from = date(document,"validFrom");
                state = check("active".equals(str(document,"state")) && (from == null || !from.isAfter(entry))
                    && date(document,"validUntil").compareTo(required) >= (exclusive ? 1 : 0));
                message = "旅行证件须至少有效至"+required+(exclusive ? "之后" : "")+"。";
            }
            case "document.issued" -> {
                var issued = date(document,"issuedOn");
                state = issued==null ? UNKNOWN : check(!issued.isAfter(entry) && !issued.isBefore(entry.minusYears(years)));
                message = "旅行证件须在过去"+years+"年内签发。";
                input = Map.of("kind","date","field","issuedOn");
            }
            case "document.authorization-buffer" -> {
                state = auth==null || date(document,"validUntil")==null ? UNKNOWN : check(!date(document,"validUntil").isBefore(date(auth,"validUntil").plusMonths(months)));
                message = "旅行证件须在授权到期后至少仍有效"+months+"个月。";
            }
            case "purpose.in" -> {
                state = applicable(has(rule.get("values"),purpose));
                message = "此路径的适用入境目的。";
            }
            case "policy.window" -> {
                // 检查行程是否落在政策已确认的临时试行/生效窗口期内，超出窗口则降级为 UNKNOWN
                var from = date(rule,"from");
                var until = date(rule,"until");
                state = from!=null && entry.isBefore(from) || until!=null &&
                    ("entry".equals(str(rule,"basis")) ? entry : exit).isAfter(until) ? UNKNOWN : PASS;
                message = "旅行须处于该条政策已确认的生效期限内。";
            }
            case "age.minimum" -> {
                var birth = date(traveler,"birthOn");
                state = birth==null ? UNKNOWN : applicable(!entry.isBefore(birth.plusYears(years)));
                message = "入境时须年满"+years+"岁。";
            }
            case "fact.confirmed" -> {
                code = str(rule,"code");
                var answer = lookupFact(code);
                if (flag(rule,"ifRecorded") && !answer.recorded()) return new Result(PASS,List.of());
                var value = answer.value();
                state = value != null && value.isBoolean() ? check(value.asBoolean()) : UNKNOWN;
                message = str(rule,"message");
                input = Map.of("kind","confirmation","code",code);
            }
            case "stay.limit" -> {
                // 单次停留天数上限优先级：授权自带天数 > 单次签证专用天数 > 固定天数 > 按月换算天数

                if (granted) {
                    if (auth!=null && auth.hasNonNull("perEntryStayDays")) limit = auth.get("perEntryStayDays").asLong();
                } else if (single && rule.path("singleDays").asInt(0)!=0) limit = rule.get("singleDays").asLong();
                else if (rule.hasNonNull("days")) limit = rule.get("days").asLong();
                else if (months!=0) limit = DAYS.between(entry,entry.plusMonths(months));
                state = limit==null ? UNKNOWN : check(DAYS.between(entry,exit)+1<=limit);
                message = limit==null ? "请补充实际获准单次停留天数。" : "本次入境最多允许停留"+limit+"天。";
            }
            case "stay.quota" -> {
                // 区域累计停留配额校验，并附带前端展示历史明细或补充锚点日期所需的输入提示
                var quota = new Quota(rule);
                int max = rule.get("maxDays").asInt();
                state = quota.evaluate(max);
                message = "按已录入旅行历史及本次行程计算，累计停留不得超过"+max+"天。";
                String set = str(rule,"setId");
                var from = quota.from(entry);
                if (from!=null) input = Map.of("kind","history","setId",set,"from",from.toString(),"until",exit.toString());
                else if ("anchored".equals(str(quota.window,"kind")))
                    input = Map.of("kind","date","field","quota.anchor:"+set);
            }
            case "authorization.entries" -> {
                // 校验授权入境次数是否足够（排除已消耗的单次授权及不满足多次入境要求的情况）
                boolean used = single && consumed(), ignore = flag(rule,"ignoreExhaustion"), multiple = flag(rule,"multiple");
                String usage = str(auth,"usageState"), allowance = str(auth,"entryAllowance");
                state = auth==null ? UNKNOWN : !ignore && ("exhausted".equals(usage) || used)
                    || multiple && !"multiple".equals(allowance)
                    || rule.hasNonNull("allowances") && !has(rule.get("allowances"),allowance) ? FAIL :
                    !ignore && UNKNOWN.equals(usage) ? UNKNOWN : PASS;
                message = used && !ignore ? "旅行历史显示这张单次签证已用于此前入境，不能用于再次入境。" :
                    multiple ? "需要有效多次入境授权。" : "须有可用入境次数。";
            }
            case "authorization.valid" -> { return validity(rule); }
            default -> throw new IllegalArgumentException("Unsupported policy operator: "+op);
        }
        var item=condition(kind,code,state,message,input);
        if(limit!=null && flag(archive,"assistant"))item.put("maxDays",limit);
        return new Result(state,List.of(item));
    }
}
