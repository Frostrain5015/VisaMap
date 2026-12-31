package tech.frostrain.api.eligibility;

import java.time.LocalDate;
import java.util.*;
import tools.jackson.databind.JsonNode;

import static java.time.temporal.ChronoUnit.DAYS;

/** A single route and credential pair. All dates are inclusive calendar dates. */
record Rules(JsonNode archive, JsonNode traveler, JsonNode document, JsonNode auth, JsonNode route,
             String purpose, LocalDate entry, LocalDate exit, LocalDate today, Map<String,JsonNode> territories) {
    static final String PASS="pass", FAIL="fail", NA="not_applicable", UNKNOWN="unknown";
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
    static String negate(String state) {
        return switch (state) { case PASS -> FAIL; case FAIL -> PASS; default -> state; };
    }
    static String combine(List<String> values, boolean any) {
        if (values.stream().allMatch(NA::equals)) return NA;
        if (any) return values.contains(PASS) ? PASS : values.contains(UNKNOWN) ? UNKNOWN : FAIL;
        return values.contains(FAIL) ? FAIL : values.contains(NA) ? NA : values.contains(UNKNOWN) ? UNKNOWN : PASS;
    }

    private record Fact(boolean recorded, JsonNode value) {}
    private JsonNode fact(String code) { return lookupFact(code).value(); }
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

    private boolean consumed() {
        for (var s : archive.path("stays")) {
            if (id(auth).equals(str(s,"authorizationId")) && id(document).equals(str(s,"documentId"))
                    && flag(s,"usesAuthorizationEntry") && !"planned".equals(str(s,"status"))
                    && !date(s,"entryOn").isAfter(today) && date(s,"entryOn").isBefore(entry)) return true;
        }
        return false;
    }

    record Interval(long start, long end) {}
    private final class Quota {
        final JsonNode window, members;
        final List<Interval> merged = new ArrayList<>();
        LocalDate anchor;
        Quota(JsonNode r) {
            String set = str(r,"setId");
            window = r.get("window");
            members = territories.get(set);
            var intervals = new ArrayList<Interval>();
            intervals.add(new Interval(entry.toEpochDay(),exit.toEpochDay()));
            for (var s : archive.path("stays")) {
                if (!"planned".equals(str(s,"status")) && id(traveler).equals(str(s,"travelerId"))
                        && has(members,str(s,"jurisdictionId")))
                    intervals.add(new Interval(date(s,"entryOn").toEpochDay(),date(s,"exitOn").toEpochDay()));
            }
            intervals.sort(Comparator.comparingLong(Interval::start));
            for (var interval : intervals) {
                if (!merged.isEmpty() && interval.start <= merged.getLast().end + 1) {
                    var last = merged.removeLast();
                    merged.add(new Interval(last.start,Math.max(last.end,interval.end)));
                } else merged.add(interval);
            }
            var recorded = fact("quota.anchor:" + set);
            if (recorded == null) anchor = LocalDate.ofEpochDay(merged.getFirst().start);
            else if (recorded.isString() && recorded.asString().matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
                try { anchor = LocalDate.parse(recorded.asString()); }
                catch (java.time.DateTimeException ignored) { anchor = null; }
            }
        }
        LocalDate from(LocalDate on) {
            int months = window.path("months").asInt(0);
            return switch (str(window,"kind")) {
                case "rolling" -> on.minusDays(window.get("days").asInt()-1);
                case "rolling-months" -> on.minusMonths(months).plusDays(1);
                case "calendar-year" -> on.withDayOfYear(1);
                default -> anchor == null || on.isBefore(anchor) || !on.isBefore(anchor.plusMonths(months)) ? null : anchor;
            };
        }
        String evaluate(int max) {
            if (members == null || DAYS.between(entry,exit) > 3650) return UNKNOWN;
            for (var on=entry; !on.isAfter(exit); on=on.plusDays(1)) {
                var from = from(on);
                if (from == null) return UNKNOWN;
                long count=0;
                for (var stay : merged) {
                    if (stay.start > on.toEpochDay()) break;
                    count += Math.max(0, Math.min(stay.end,on.toEpochDay()) - Math.max(stay.start,from.toEpochDay()) + 1);
                }
                if (count > max) return FAIL;
            }
            return PASS;
        }
    }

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
    private String firstEntry(LocalDate from, LocalDate until) {
        var deadline = date(auth,"initialEntryDeadlineOn");
        if (deadline == null) return UNKNOWN;
        if (deadline.isAfter(until) || from != null && deadline.isBefore(from)) return FAIL;
        var first = date(auth,"firstEnteredOn");
        if (first == null) return entry.isAfter(deadline) ? UNKNOWN : PASS;
        return check((from == null || !first.isBefore(from)) && !first.isAfter(deadline) && !first.isAfter(entry));
    }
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
        Object input = null;
        int months = rule.path("months").asInt(0), years = rule.path("years").asInt(0);
        boolean single = "single".equals(str(auth,"entryAllowance"));
        switch (op) {
            case "document.applicable" -> {
                state = applicable(!rule.hasNonNull("destinations") || has(rule.get("destinations"),str(route,"destinationId")));
                message = "该旅行证件须适用于当前目的地。";
            }
            case "document.valid" -> {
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
                state = auth==null ? UNKNOWN : check(!date(document,"validUntil").isBefore(date(auth,"validUntil").plusMonths(months)));
                message = "旅行证件须在授权到期后至少仍有效"+months+"个月。";
            }
            case "purpose.in" -> {
                state = applicable(has(rule.get("values"),purpose));
                message = "此路径的适用入境目的。";
            }
            case "policy.window" -> {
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
                Long limit = null;
                if (granted) {
                    if (auth!=null && auth.hasNonNull("perEntryStayDays")) limit = auth.get("perEntryStayDays").asLong();
                } else if (single && rule.path("singleDays").asInt(0)!=0) limit = rule.get("singleDays").asLong();
                else if (rule.hasNonNull("days")) limit = rule.get("days").asLong();
                else if (months!=0) limit = DAYS.between(entry,entry.plusMonths(months));
                state = limit==null ? UNKNOWN : check(DAYS.between(entry,exit)+1<=limit);
                message = limit==null ? "请补充实际获准单次停留天数。" : "本次入境最多允许停留"+limit+"天。";
            }
            case "stay.quota" -> {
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
        return new Result(state,List.of(condition(kind,code,state,message,input)));
    }
}
