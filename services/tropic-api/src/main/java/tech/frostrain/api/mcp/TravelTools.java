package tech.frostrain.api.mcp;

import java.time.*;
import tech.frostrain.api.identity.AssistantGrants;
import tech.frostrain.contracts.Messages.ExchangeRates;
import java.util.*;
import org.springframework.stereotype.Service;
import tech.frostrain.api.briefing.*;
import tech.frostrain.api.eligibility.Assessments;
import tech.frostrain.api.eligibility.Engine.Destination;
import tech.frostrain.api.identity.AssistantGrants.Grant;
import tech.frostrain.api.notification.MailSettings;
import tech.frostrain.api.places.Guide;
import tech.frostrain.api.policy.Publication;
import tech.frostrain.api.travel.*;
import tech.frostrain.api.wallet.*;
import tech.frostrain.api.workspace.WorkspaceService;
import tech.frostrain.api.workspace.WorkspaceService.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** MCP 应用层。查询复用正式业务服务，写操作按用途限制可变字段。 */
@Service
public record TravelTools(WorkspaceService workspaces,Assessments assessments,Guide guide,Briefings briefs,
                          TripReport reports,Plans plans,MailSettings mail,Publication policy,JsonMapper json) {
    private static void check(boolean ok,String message){if(!ok)throw new IllegalArgumentException(message);}
    private static String text(JsonNode args,String key){return args.path(key).asString("").strip();}
    private static LocalDate date(JsonNode args,String key,LocalDate fallback){
        return args.has(key)?LocalDate.parse(text(args,key)):fallback;
    }
    private static LocalDate today(){return LocalDate.now(ZoneId.of("Asia/Shanghai"));}
    private String code(JsonNode args){
        String code=args.has("cityId")?guide.city(args.get("cityId").asLong()).code():text(args,"code").toUpperCase(Locale.ROOT);
        check(!guide.destination(code).isMissingNode(),"请先搜索目的地代码或城市 ID");
        return code;
    }
    private List<Stop> selected(State state,JsonNode args){
        return state.line().stream().filter(t->t.recorded()==null)
            .filter(t->!args.has("tripId")||Objects.equals(t.tripId(),text(args,"tripId")))
            .filter(t->!args.has("stopId")||t.id().equals(text(args,"stopId"))).toList();
    }
    public Object call(Grant grant,String tool,JsonNode args){
        String owner=grant.owner();
        switch(tool){
            case "search_places": return guide.search(text(args,"query"));
            case "get_destination": {
                if(args.has("cityId"))return guide.city(args.path("cityId").asLong());
                String code=code(args);
                return Map.of("code",code,"destination",guide.destination(code),"cities",guide.featured(code));
            }
            case "get_travel_advisory": {
                var info=guide.advisory(code(args));
                return Map.of("coverage",info.isMissingNode()?"not_covered":info.isEmpty()?"none_published":"published","source","https://cs.mfa.gov.cn/","catalogueOnly",true,"advisory",info.isMissingNode()?Map.of():info);
            }
            case "get_weather": {
                LocalDate start=date(args,"start",today()),end=date(args,"end",start.plusDays(6));
                check(!end.isBefore(start),"结束日期早于开始日期");
                return reports.weather(guide.city(args.path("cityId").asLong()).cityId(),start,end);
            }
            case "get_exchange_rate": return rates(briefs.rates(),args);
        }
        Snapshot snap=workspaces.forPlanning(owner);
        var state=snap.state();
        String stop=text(args,"stopId");
        switch(tool){
            case "get_travel_profile":{
                var q=state.query();
                Map<String,LocalDate> expires=Objects.requireNonNullElse(q.expires(),Map.of());
                var documents=q.ids().stream().map(id->Map.of("id",id,"name",documentName(id),
                    "validUntil",expires.containsKey(id)?expires.get(id).toString():"not_recorded")).toList();
                var endorsements=visas(owner,state).stream().filter(v->"permit".equals(text(v,"boundDocumentId"))).toList();
                return Map.of("documents",q.ids(),"documentDetails",documents,"expires",expires,
                    "endorsements",endorsements,"endorsementStatus",endorsements.isEmpty()?"not_recorded":"recorded",
                    "includeVisas",q.include(),"homeCity",state.homeCityId()==null?"":guide.city(state.homeCityId()).name(),
                    "paymentTools",state.tools(),"mode",grant.mode(),"scope",grant.scope());
            }
            case "list_visas":return visas(owner,state);
            case "get_travel_history","get_travel_stats":{
                var start=date(args,"start",LocalDate.MIN);
                var end=date(args,"end",today());
                check(!end.isBefore(start),"请核对日期");
                var visits=state.trips().stream().filter(t->!t.start().isAfter(end)&&!t.end().isBefore(start))
                    .sorted(Comparator.comparing(Stop::start)).toList();
                if(tool.equals("get_travel_history"))return page(visits,args);
                long days=0,last=Long.MIN_VALUE;
                for(var t:visits){
                    long first=Math.max(t.start().toEpochDay(),start.toEpochDay());
                    long until=Math.min(t.end().toEpochDay(),end.toEpochDay());
                    days+=Math.max(0,until-Math.max(first,last+1)+1);
                    last=Math.max(last,until);
                }
                return Map.of("days",days,"destinations",visits.stream().map(Stop::code).distinct().toList(),
                    "cities",visits.stream().map(Stop::cityId).distinct().count());
            }
            case "list_favorites":return page(state.favs().stream().map(guide::favorite).toList(),args);
            case "get_payment_guide":return reports.payment(code(args),state.tools());
            case "list_trips","get_trip":return Map.of("revision",snap.revision(),"journeys",Plans.journeys(state),
                "stops",page(selected(state,args),args));
            case "list_reminders":return Map.of("mail",mail.preference(owner),"stops",selected(state,args).stream()
                .filter(t->t.reminderDays()!=null&&t.reminderDays()>0).toList());
            case "schedule_reminder","cancel_reminder":{
                int days=tool.equals("schedule_reminder")?args.path("daysBefore").asInt():0;
                var updated=plans.reminder(owner,snap,stop,days);
                return Map.of("revision",updated.revision(),"daysBefore",days,"mailEnabled",mail.preference(owner).enabled());
            }
            case "subscribe_changes":{
                mail.subscribe(owner,args.path("enabled").asBoolean());
                return mail.preference(owner);
            }
            case "complete_task":return plans.task(owner,state,stop,text(args,"title"),args.path("completed").asBoolean(true));
            case "add_favorite":{
                var site=guide.sight(text(args,"siteId"));
                workspaces.setFavorite(owner,site.siteId(),true);
                return site;
            }
            case "create_trip_draft","propose_trip_changes","record_visit","simulate_trip":{
                var proposal=json.treeToValue(args,Plans.Proposal.class);
                boolean replacing=proposal.tripId()!=null||proposal.replaceStopId()!=null;
                check(proposal.tripId()==null||proposal.replaceStopId()==null,ToolRegistry.DELETE_HELP);
                if(tool.equals("propose_trip_changes"))check(replacing,ToolRegistry.DELETE_HELP);
                else if(!tool.equals("simulate_trip"))check(!replacing,"新增行程不能覆盖现有计划");
                var change=new Plans.Change(proposal,tool.equals("record_visit"));
                boolean simulate=tool.equals("simulate_trip");
                if(!simulate){
                    var receipt=plans.receipt(grant,snap,change);
                    if(receipt.isPresent())return receipt.get();
                }
                var result=plans.apply(state,change,simulate?"":UUID.randomUUID().toString());
                var before=assessments.assistant(owner,snap.revision(),state,"tourism");
                var after=assessments.assistant(owner,snap.revision(),result.state(),"tourism");
                var out=new LinkedHashMap<String,Object>();
                out.put(simulate?"proposed":"applied",result.preview());
                out.put("publicationId",after.publicationId());
                out.put("impact",impact(state,result.state(),before,after));
                return simulate?out:plans.commit(grant,snap,change,result,out);
            }
            case "find_destinations","check_entry","compare_destinations","simulate_visa":
                return destinations(owner,snap,tool,args);
            case "get_stay_quota":{
                var result=assessments.assistant(owner,snap.revision(),state,"tourism");
                return Map.of("current",result.quotas(),"byStop",result.stopQuotas(),"evaluatedAt",result.evaluatedAt());
            }
            case "get_trip_briefing","get_trip_checklist","get_trip_changes":{
                var result=assessments.assistant(owner,snap.revision(),state,"tourism");
                var rows=reports.report(owner,snap,selected(state,args),result,!tool.equals("get_trip_briefing"));
                var versions=new LinkedHashMap<String,Object>();
                for(var row:rows)versions.put(((Stop)row.get("stop")).id(),row.get("fingerprint"));
                check(List.of("cursor","previous","versions").stream().filter(args::has).count()<=1,"请只传 cursor、previous、versions 其中一项");
                String scope=AssistantGrants.hash(json.writeValueAsString(List.of(owner,text(args,"tripId"),text(args,"stopId"))));
                var previous=previous(args,scope);
                String cursor=Base64.getUrlEncoder().withoutPadding().encodeToString(json.writeValueAsBytes(List.of(scope,versions)));
                var removed=new TreeSet<>(previous.propertyNames());
                removed.removeAll(versions.keySet());
                if(tool.equals("get_trip_changes"))rows.removeIf(row->row.get("fingerprint").equals(
                    text(previous,((Stop)row.get("stop")).id())));
                return Map.of("publicationId",result.publicationId(),"evaluatedAt",result.evaluatedAt(),"stops",rows,
                    "versions",versions,"removed",removed,"cursor",cursor);
            }
            default:throw new IllegalArgumentException("未知工具");
        }
    }
    // 游标仅封装同一查询范围及客户端本就可见的版本号，不携带行程内容或权限。
    private JsonNode previous(JsonNode args,String scope){
        if(!args.has("cursor"))return args.path(args.has("versions")?"versions":"previous");
        var data=json.readTree(Base64.getUrlDecoder().decode(text(args,"cursor")));
        check(data!=null&&data.isArray()&&scope.equals(data.path(0).asString(""))&&data.path(1).isObject()
            &&data.path(1).size()<=20&&data.path(1).values().stream().allMatch(JsonNode::isString),"请传入相同查询范围的游标");
        return data.path(1);
    }
    static Map<String,Object> rates(ExchangeRates snapshot,JsonNode args){
        boolean all=args.path("all").asBoolean(false);
        check(!all||!args.has("symbols"),"请只传 symbols 或 all");
        var symbols=new LinkedHashSet<String>();
        if(args.has("symbols"))for(var value:args.path("symbols")){
            String name=value.asString().toUpperCase(Locale.ROOT);
            check(name.matches("[A-Z]{3}"),"请使用三位币种代码");
            symbols.add(name);
        }else if(all)symbols.addAll(snapshot.rates().keySet());
        else symbols.addAll(List.of("HKD","MOP","USD","EUR","JPY","SGD","THB","GBP"));
        var selected=new LinkedHashMap<String,Double>();
        for(String symbol:symbols){
            if(symbol.equals(snapshot.base()))selected.put(symbol,1d);
            else if(snapshot.rates().containsKey(symbol))selected.put(symbol,snapshot.rates().get(symbol));
        }
        symbols.removeAll(selected.keySet());
        return Map.of("base",snapshot.base(),"basis","每 1 "+snapshot.base()+" 可兑换的目标货币数量",
            "source",snapshot.source(),"fetchedAt",snapshot.fetchedAt(),"fetchedAtIso",Instant.ofEpochMilli(snapshot.fetchedAt()),
            "rates",selected,"missing",symbols);
    }
    private static String documentName(String id){
        return switch(id){
            case "id-cn" -> "居民身份证";
            case "passport-cn" -> "中国普通护照";
            case "permit" -> "往来港澳通行证";
            case "permit-tw" -> "大陆居民往来台湾通行证";
            case "passport-hk" -> "香港特别行政区护照";
            default -> id;
        };
    }
    private List<JsonNode> visas(String owner,State state){
        var used=assessments.usedVisas(owner,state);
        var items=new ArrayList<JsonNode>();
        for(var v:assessments.authorizations(owner,state)){
            if(Set.of("archived","demo").contains(text(v,"state")))continue;
            var item=json.createObjectNode();
            for(String field:List.of("id","typeId","boundDocumentId","validFrom","validUntil","entryAllowance",
                    "perEntryStayDays","issuerId","issuedOn","state","usageState"))if(v.has(field))item.set(field,v.get(field));
            var type=policy.authorizationType(text(v,"typeId"));
            item.put("name",type==null?"unknown":text(type,"label"));
            item.put("documentName",documentName(text(v,"boundDocumentId")));
            if(v.hasNonNull("validUntil"))item.put("expired",date(v,"validUntil",today()).isBefore(today()));
            if("single".equals(text(v,"entryAllowance")))item.put("remainingByRecordedUsage",
                used.contains(text(v,"id"))||"exhausted".equals(text(v,"usageState"))?0:1);
            items.add(item);
        }
        return items;
    }

    private Map<String,Object> page(List<?> entries,JsonNode args){
        int offset=args.path("offset").asInt(0);
        return Map.of("total",entries.size(),"offset",offset,"items",entries.stream().skip(offset).limit(50).toList());
    }
    private List<Object> impact(State state,State next,Assessments.Response old,Assessments.Response result){
        var changes=new ArrayList<Object>();
        for(var t:next.line()){
            if(t.recorded()!=null)continue;
            var was=state.line().stream().filter(s->s.id().equals(t.id())).findFirst().orElse(null);
            var before=was==null?Map.of():reports.entry(was,old);
            var after=reports.entry(t,result);
            if(!t.equals(was)||!before.equals(after))changes.add(Map.of("stop",t,"before",before,"after",after));
        }
        for(var t:state.line())if(t.recorded()==null && next.line().stream().noneMatch(s->s.id().equals(t.id())))
            changes.add(Map.of("stop",t,"before",reports.entry(t,old),"after",Map.of("status","removed")));
        return changes;
    }

    /** 按用户指定日期替换查询窗口，模拟新增签证时对比同一日期下的实际钱包。 */
    private Object destinations(String owner,Snapshot snap,String tool,JsonNode args){
        var s=snap.state();
        var q=s.query();
        if(tool.equals("check_entry") && args.has("stopId")){
            check(!args.has("start")&&!args.has("end")&&!args.has("cityId")&&!args.has("code")&&!args.has("purpose"),
                "按站点查询只传 stopId 和可选的 detail");
            var t=selected(s,args).stream().findFirst().orElseThrow(()->new IllegalArgumentException("找不到计划中的站点"));
            var result=assessments.assistant(owner,snap.revision(),s,"tourism");
            var decision=new LinkedHashMap<>(reports.entry(t,result));
            var row=result.itinerary().get(t.id());
            if(args.path("detail").asBoolean(false)&&row!=null)decision.putAll(EntryDecision.describe(row,json,true));
            decision.put("code",t.code());
            decision.put("name",guide.destination(t.code()).path("name").asString(t.code()));
            Set<String> refs=new HashSet<>();
            for(var ref:json.valueToTree(decision).path("sourceIds"))refs.add(ref.asString());
            for(var option:json.valueToTree(decision).path("paths"))for(var ref:option.path("sourceIds"))refs.add(ref.asString());
            var sources=policy.references().get("sources").values().stream().filter(x->refs.contains(x.path("id").asString())).toList();
            return Map.of("from",decision.getOrDefault("entryOn",t.start()),"until",decision.getOrDefault("exitOn",t.end()),
                "destinations",page(List.of(decision),args),"publicationId",result.publicationId(),"sources",sources,
                "evaluatedAt",result.evaluatedAt(),"includeVisas",q.include());
        }
        var start=date(args,"start",q.trip().startsOn());
        var end=date(args,"end",args.has("start")?start:q.trip().endsOn());
        check(!end.isBefore(start)&&start.getYear()>=1900&&end.getYear()<=2200&&!end.isAfter(start.plusYears(2)),"请核对旅行日期");
        var query=new Selection(q.ids(),q.expires(),tool.equals("simulate_visa")||q.include(),new Selection.Dates(start,end,"tourism"));
        var visas=new ArrayList<>(Objects.requireNonNullElse(s.visas(),List.<Authorization>of()));
        var temp=new State(query,s.facts(),s.tools(),s.line(),s.trips(),s.favs(),s.reminders(),s.journeys(),visas,s.homeCityId());
        String purpose=args.has("purpose")?text(args,"purpose"):"tourism";
        var result=assessments.assistant(owner,snap.revision(),temp,purpose);
        check(!result.results().isEmpty(),"请先填写旅行证件有效期");
        Set<String> omit=new HashSet<>();
        if(args.path("excludeVisited").asBoolean(false))s.trips().forEach(t->omit.add(t.code()));
        if(tool.equals("simulate_visa")){
            String type=text(args,"typeId");
            var def=policy.authorizationType(type);
            check(def!=null && q.ids().contains("passport-cn"),"请使用入境查询返回的有效签证类型和中国护照");
            var from=date(args,"validFrom",start);
            var until=date(args,"validUntil",end);
            check(!from.isAfter(until),"签证有效期有误");
            var visa=new Authorization(UUID.randomUUID().toString(),type,"passport-cn",null,from,until,
                text(args,"allowance").equals("multiple")?"multiple":"single",null,null,null);
            result.results().stream().filter(d->d.suggestedPathId()!=null).forEach(d->omit.add(d.destinationId()));
            visas.add(visa);
            result=assessments.assistant(owner,snap.revision(),temp,purpose);
        }
        Set<String> codes=new LinkedHashSet<>();
        if(tool.equals("check_entry"))codes.add(code(args));
        if(tool.equals("compare_destinations")){
            for(var code:args.path("codes"))codes.add(code.asString());
            check(!codes.isEmpty()&&guide.codes().containsAll(codes),"请检查目的地代码");
        }
        var items=new ArrayList<Object>();
        Set<String> refs=new HashSet<>();
        for(var d:result.results()){
            String id=d.destinationId();
            if(omit.contains(id)||(!codes.isEmpty()&&!codes.contains(id)))continue;
            var country=guide.destination(id);
            var path=EntryDecision.path(d);
            var p=json.valueToTree(path);
            if(codes.isEmpty()){
                if((tool.equals("simulate_visa")||args.path("reachableOnly").asBoolean(true))&&d.suggestedPathId()==null)continue;
                if(!country.path("region").asString("").contains(text(args,"region")))continue;
                if(args.has("kind")&&!text(args,"kind").equals(p.path("kind").asString("")))continue;
            }
            var row=new LinkedHashMap<String,Object>();
            row.put("code",id);row.put("name",country.path("name").asString(id));
            row.put("state",path.get("state"));row.put("kind",path.get("kind"));
            if(!codes.isEmpty()){
                boolean detail=args.path("detail").asBoolean(!tool.equals("check_entry"));
                row.putAll(EntryDecision.describe(d,json,detail));
                for(var ref:json.valueToTree(row).path("sourceIds"))refs.add(ref.asString());
                if(detail)for(var option:d.paths())for(var ref:json.valueToTree(option).path("sourceIds"))refs.add(ref.asString());
            }
            items.add(row);
        }
        var sources=policy.references().get("sources").values().stream().filter(x->refs.contains(x.path("id").asString())).toList();
        return Map.of("from",start,"until",end,"destinations",page(items,args),"publicationId",result.publicationId(),
            "sources",sources,"evaluatedAt",result.evaluatedAt(),"includeVisas",query.include());
    }
}
