package tech.frostrain.api.mcp;

import java.time.*;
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
                return Map.of("source","https://cs.mfa.gov.cn/","catalogueOnly",true,"advisory",info.isMissingNode()?Map.of():info);
            }
            case "get_weather": {
                LocalDate start=date(args,"start",today()),end=date(args,"end",start.plusDays(6));
                check(!end.isBefore(start),"结束日期早于开始日期");
                return reports.weather(guide.city(args.path("cityId").asLong()).cityId(),start,end);
            }
            case "get_exchange_rate": return briefs.rates();
        }
        Snapshot snap=workspaces.forPlanning(owner);
        var state=snap.state();
        String stop=text(args,"stopId");
        switch(tool){
            case "get_travel_profile":return Map.of("documents",state.query().ids(),"expires",Objects.requireNonNullElse(state.query().expires(),Map.of()),
                "includeVisas",state.query().include(),"homeCity",state.homeCityId()==null?"":guide.city(state.homeCityId()).name(),
                "paymentTools",state.tools(),"mode",grant.mode());
            case "list_visas": {
                var used=assessments.usedVisas(owner,state);
                return Objects.requireNonNullElse(state.visas(),List.<Authorization>of()).stream().map(v->{
                    var item=json.valueToTree(v).deepCopy();
                    var record=(tools.jackson.databind.node.ObjectNode)item;
                    record.remove("label");
                    record.put("expired",v.validUntil().isBefore(today()));
                    if("single".equals(v.entryAllowance())) record.put("remainingByRecordedUsage",used.contains(v.id())?0:1);
                    return record;
                }).toList();
            }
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
                var favs=new ArrayList<>(state.favs());
                if(!favs.contains(site.siteId())){
                    check(favs.size()<500,"收藏已满");
                    favs.add(site.siteId());
                    workspaces.save(owner,new Snapshot(snap.revision(),WorkspaceService.plan(state,state.line(),state.trips(),state.journeys(),favs)));
                }
                return site;
            }
            case "create_trip_draft","propose_trip_changes","record_visit","simulate_trip":{
                var proposal=json.treeToValue(args,Plans.Proposal.class);
                boolean replacing=proposal.tripId()!=null||proposal.replaceStopId()!=null;
                if(tool.equals("propose_trip_changes"))check(replacing,"请指定替换的行程或站点");
                else if(!tool.equals("simulate_trip"))check(!replacing,"新增行程不能覆盖现有计划");
                var change=new Plans.Change(proposal,tool.equals("record_visit"));
                var result=plans.apply(state,change,"");
                var before=assessments.simulate(owner,snap.revision(),state);
                var after=assessments.simulate(owner,snap.revision(),result.state());
                var out=new LinkedHashMap<String,Object>();
                out.put("proposed",result.preview());
                out.put("publicationId",after.publicationId());
                out.put("impact",impact(state,result.state(),before,after));
                if(!tool.equals("simulate_trip")){
                    out.put("draftId",plans.propose(grant,snap,change));
                    out.put("status","awaiting_approval");
                }
                return out;
            }
            case "find_destinations","check_entry","compare_destinations","simulate_visa":
                return destinations(owner,snap,tool,args);
            case "get_stay_quota":{
                var result=assessments.simulate(owner,snap.revision(),state);
                return Map.of("current",result.quotas(),"byStop",result.stopQuotas(),"evaluatedAt",result.evaluatedAt());
            }
            case "get_trip_briefing","get_trip_checklist","get_trip_changes":{
                var result=assessments.simulate(owner,snap.revision(),state);
                var rows=reports.report(owner,snap,selected(state,args),result,!tool.equals("get_trip_briefing"));
                var versions=new LinkedHashMap<String,Object>();
                for(var row:rows)versions.put(((Stop)row.get("stop")).id(),row.get("fingerprint"));
                var removed=new HashSet<>(args.path("previous").propertyNames());
                removed.removeAll(versions.keySet());
                if(tool.equals("get_trip_changes"))rows.removeIf(row->row.get("fingerprint").equals(
                    text(args.path("previous"),((Stop)row.get("stop")).id())));
                return Map.of("publicationId",result.publicationId(),"evaluatedAt",result.evaluatedAt(),"stops",rows,
                    "versions",versions,"removed",removed);
            }
            default:throw new IllegalArgumentException("未知工具");
        }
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
        return changes;
    }

    /** 按用户指定日期替换查询窗口，模拟新增签证时对比同一日期下的实际钱包。 */
    private Object destinations(String owner,Snapshot snap,String tool,JsonNode args){
        var s=snap.state();
        var q=s.query();
        var start=date(args,"start",q.trip().startsOn());
        var end=date(args,"end",args.has("start")?start:q.trip().endsOn());
        check(!end.isBefore(start)&&start.getYear()>=1900&&end.getYear()<=2200&&!end.isAfter(start.plusYears(2)),"请核对旅行日期");
        var query=new Selection(q.ids(),q.expires(),tool.equals("simulate_visa")||q.include(),new Selection.Dates(start,end,"tourism"));
        var visas=new ArrayList<>(Objects.requireNonNullElse(s.visas(),List.<Authorization>of()));
        var temp=new State(query,s.facts(),s.tools(),s.line(),s.trips(),s.favs(),s.reminders(),s.journeys(),visas,s.homeCityId());
        var result=assessments.simulate(owner,snap.revision(),temp);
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
            result=assessments.simulate(owner,snap.revision(),temp);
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
            var path=TripReport.path(d);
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
                row.put("paths",d.paths().stream().filter(x->Boolean.TRUE.equals(x.get("enabled"))).toList());
                for(var option:d.paths())for(var ref:json.valueToTree(option).path("sourceIds"))refs.add(ref.asString());
            }
            items.add(row);
        }
        var sources=policy.references().get("sources").values().stream().filter(x->refs.contains(x.path("id").asString())).toList();
        return Map.of("from",start,"until",end,"destinations",page(items,args),"publicationId",result.publicationId(),
            "sources",sources,"evaluatedAt",result.evaluatedAt(),"includeVisas",query.include());
    }
}
