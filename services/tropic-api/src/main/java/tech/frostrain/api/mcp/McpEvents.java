package tech.frostrain.api.mcp;

import java.io.IOException;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tech.frostrain.api.briefing.TripReport;
import tech.frostrain.api.eligibility.Assessments;
import tech.frostrain.api.identity.AssistantGrants;
import tech.frostrain.api.identity.AssistantGrants.Grant;
import tech.frostrain.api.travel.Stop;
import tech.frostrain.api.workspace.WorkspaceService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** 两种事件共用正式行前报告：变化订阅只发差异，倒计时订阅按明确日期发送当前快照。 */
@Service
public class McpEvents {
    public static final String CHANGE="trip.checklist_changed",DEPARTURE="trip.departure_approaching";
    private static final long DEFAULT_TTL=7*24*3600_000L;
    private static final int MAX_ATTEMPTS=6;
    private record Filters(String tripId,String stopId,String minimumPriority,List<Integer> leadDays,String timeZone){}
    private record Sub(String id,String grantId,String subject,String name,Filters filters,String url,String secret,long expires,String baseline){}
    private record Delivery(String id,String subId,String body,int attempts,String name,String url,String key){}
    public static final class CallbackError extends RuntimeException {}
    private final JdbcTemplate db;private final TransactionTemplate tx;private final JsonMapper json;private final EventWebhook webhook;
    private final WorkspaceService workspaces;private final AssessmentSource assessments;private final TripReport reports;
    @FunctionalInterface interface AssessmentSource { Assessments.Response simulate(String owner,long revision,WorkspaceService.State state); }
    @org.springframework.beans.factory.annotation.Autowired
    public McpEvents(JdbcTemplate db,TransactionTemplate tx,JsonMapper json,EventWebhook webhook,WorkspaceService workspaces,Assessments assessments,TripReport reports){
        this(db,tx,json,webhook,workspaces,(owner,revision,state)->assessments.assistant(owner,revision,state,"tourism"),reports);
    }
    McpEvents(JdbcTemplate db,TransactionTemplate tx,JsonMapper json,EventWebhook webhook,WorkspaceService workspaces,AssessmentSource assessments,TripReport reports){
        this.db=db;this.tx=tx;this.json=json;this.webhook=webhook;this.workspaces=workspaces;this.assessments=assessments;this.reports=reports;
    }
    public static boolean method(String name){return Set.of("events/list","events/subscribe","events/unsubscribe").contains(name);}
    private static void require(boolean b,String reason){if(!b)throw new IllegalArgumentException(reason);}
    private static Map<String,Object> field(String description){return Map.of("type","string","minLength",1,"maxLength",80,"description",description);}
    private static Object input(boolean departure){
        var p=new LinkedHashMap<String,Object>();p.put("tripId",field("指定行程分组；不传可监控全部未来行程"));p.put("stopId",field("指定单个站点，与 tripId 互斥"));
        p.put("minimumPriority",Map.of("type","string","enum",List.of("any","yellow","red"),"description","最低优先级：any 不限制、yellow 黄色及以上、red 仅红色风险"));
        p.put("timeZone",Map.of("type","string","description","IANA 时区，默认 Asia/Shanghai"));
        if(departure)p.put("leadDays",Map.of("type","array","minItems",1,"maxItems",10,"uniqueItems",true,"items",Map.of("type","integer","minimum",0,"maximum",90),"description","明确的出发倒计时天数，如 [7,3,1]，长度就是提醒次数。0 为出发当天。"));
        return Map.of("type","object","properties",p,"required",departure?List.of("minimumPriority","leadDays"):List.of("minimumPriority"),"additionalProperties",false);
    }
    private static Object payload(boolean departure){
        var p=new LinkedHashMap<String,Object>();var required=new ArrayList<>(List.of("scopeKey","dedupeKey","minimumPriority"));
        for(String k:required)p.put(k,Map.of("type","string"));
        String rows=departure?"stops":"changes";p.put(rows,Map.of("type","array","items",Map.of("type","object")));required.add(rows);
        if(departure){p.put("departureDate",Map.of("type","string","format","date"));required.add("departureDate");
            for(String k:List.of("leadDays","reminderNumber","reminderCount")){p.put(k,Map.of("type","integer"));required.add(k);}}
        p.put("omittedCount",Map.of("type","integer","minimum",1));
        return Map.of("type","object","properties",p,"required",required,"additionalProperties",false);
    }
    public Object events(){
        return Map.of("events",List.of(Map.of("name",CHANGE,"description","当未来行程的行前事项实质变化且达到最低优先级时推送差异；首次订阅仅建立基线。","delivery",List.of("webhook"),"inputSchema",input(false),"payloadSchema",payload(false)),
            Map.of("name",DEPARTURE,"description","按用户指定的倒计时天数，在对应时区的出发前日期检查当前行前清单，达到优先级门槛才推送；不会因普通变更提前触发。","delivery",List.of("webhook"),"inputSchema",input(true),"payloadSchema",payload(true))));
    }
    private static String optional(JsonNode node,String k){if(!node.has(k))return null;String s=node.path(k).asString("");require(node.path(k).isString()&&!s.isBlank()&&s.length()<=80,"Invalid "+k);return s;}
    private Filters filters(String name,JsonNode args){
        require(Set.of(CHANGE,DEPARTURE).contains(name),"Unknown event");require(args.isObject(),"Missing event arguments");
        var keys=new HashSet<>(List.of("tripId","stopId","minimumPriority","timeZone"));if(name.equals(DEPARTURE))keys.add("leadDays");require(keys.containsAll(args.propertyNames()),"Unknown argument");
        String trip=optional(args,"tripId"),stop=optional(args,"stopId");require(trip==null||stop==null,"Choose a trip or stop, not both");
        String priority=args.path("minimumPriority").asString("");EventChecklist.threshold(priority);
        String zone=Objects.requireNonNullElse(optional(args,"timeZone"),"Asia/Shanghai");ZoneId.of(zone);
        var dates=new TreeSet<Integer>(Comparator.reverseOrder());
        if(name.equals(DEPARTURE)){
            var arr=args.path("leadDays");require(arr.isArray()&&arr.size()>0&&arr.size()<=10,"leadDays must contain 1–10 reminders");
            for(var v:arr){require(v.isIntegralNumber()&&v.canConvertToInt()&&v.asInt()>=0&&v.asInt()<=90,"Invalid lead day");require(dates.add(v.asInt()),"Duplicate lead day");}
        }
        return new Filters(trip,stop,priority,List.copyOf(dates),zone);
    }
    private static String identifier(Grant grant,String name,Filters filter,String url,JsonMapper json){return AssistantGrants.hash(grant.id()+"|"+grant.owner()+"|"+name+"|"+json.writeValueAsString(filter)+"|"+url);}
    private static List<Stop> scope(WorkspaceService.State state,Filters f){return state.line().stream().filter(t->t.recorded()==null)
        .filter(t->f.tripId()==null||f.tripId().equals(t.tripId())).filter(t->f.stopId()==null||f.stopId().equals(t.id())).toList();}
    private Sub sub(java.sql.ResultSet r,int i)throws java.sql.SQLException{return new Sub(r.getString("id"),r.getString("grant_id"),r.getString("subject"),r.getString("event_name"),json.readValue(r.getString("filters"),Filters.class),r.getString("callback_url"),r.getString("signing_secret"),r.getLong("expires_at"),r.getString("baseline"));}
    public Object subscribe(Grant grant,JsonNode params){
        require(params.isObject(),"Invalid subscription");String name=params.path("name").asString("");Filters f=filters(name,params.path("arguments"));
        JsonNode delivery=params.path("delivery");require("webhook".equals(delivery.path("mode").asString("")),"Only webhook delivery is supported");
        String url=EventWebhook.callback(delivery.path("url").asString("")).toString(),secret=delivery.path("secret").asString("");EventWebhook.signingKey(secret);
        if(f.tripId()!=null||f.stopId()!=null)require(!scope(workspaces.forPlanning(grant.owner()).state(),f).isEmpty(),"Trip or stop does not exist in this account");
        String id=identifier(grant,name,f,url,json);long now=System.currentTimeMillis();
        JsonNode ttl=params.path("ttlMs");long duration=DEFAULT_TTL;
        if(!ttl.isMissingNode()&&!ttl.isNull()){require(ttl.isIntegralNumber()&&ttl.canConvertToLong()&&ttl.asLong()>0,"Invalid TTL");duration=Math.min(DEFAULT_TTL,ttl.asLong());}
        long expires=now+duration;
        var previous=db.query("select * from mcp_event_subscription where id=?",this::sub,id).stream().findFirst().orElse(null);
        boolean same=previous!=null&&previous.expires()>now&&Objects.equals(webhook.decrypt(previous.secret()),secret);
        if(!same){ require(db.queryForObject("select count(*) from assistant_log l join assistant_grant g on l.grant_id=g.id where g.subject=? and l.action=? and l.used_at>?",Integer.class,grant.owner(),"events/subscribe",now-300000)<25,"Too many callback verifications"); if(!webhook.verify(url,secret,id))throw new CallbackError(); }
        String encrypted=webhook.encrypt(secret);long expiry=expires;
        tx.executeWithoutResult(s->{
            var grants=db.query("select id from assistant_grant where id=? and subject=? and deadline>? for update",(r,i)->r.getString(1),grant.id(),grant.owner(),System.currentTimeMillis());
            require(!grants.isEmpty(),"Grant no longer valid");
            int updated=db.update("update mcp_event_subscription set signing_secret=?,expires_at=? where id=? and grant_id=?",encrypted,expiry,id,grant.id());
            if(updated==0){require(db.queryForObject("select count(*) from mcp_event_subscription where subject=? and expires_at>?",Integer.class,grant.owner(),now)<30,"Subscription limit reached");
                db.update("insert into mcp_event_subscription(id,grant_id,subject,event_name,filters,callback_url,signing_secret,expires_at,created_at) values(?,?,?,?,?,?,?,?,?)",id,grant.id(),grant.owner(),name,json.writeValueAsString(f),url,encrypted,expiry,now);}
        });
        var result=new LinkedHashMap<String,Object>();result.put("id",id);result.put("refreshBefore",Instant.ofEpochMilli(expires).toString());result.put("cursor",null);result.put("truncated",false);return result;
    }
    public Object unsubscribe(Grant grant,JsonNode params){
        String name=params.path("name").asString("");Filters f=filters(name,params.path("arguments"));JsonNode delivery=params.path("delivery");require("webhook".equals(delivery.path("mode").asString("")),"Only webhook delivery supported");
        String url=EventWebhook.callback(delivery.path("url").asString("")).toString();
        db.update("delete from mcp_event_subscription where id=? and grant_id=? and subject=?",identifier(grant,name,f,url,json),grant.id(),grant.owner());return Map.of();
    }
    private static String group(Stop stop,Filters filters){return filters.stopId()!=null||stop.tripId()==null?"stop:"+stop.id():"trip:"+stop.tripId();}
    private static ObjectNode groupRows(JsonMapper json,JsonNode baseline,List<Stop> stops){var out=json.createObjectNode();for(var t:stops)if(baseline.has(t.id()))out.set(t.id(),baseline.get(t.id()));return out;}
    private ObjectNode snapshot(Sub sub,WorkspaceService.Snapshot snap,List<Stop> stops,JsonNode old){
       var out=json.createObjectNode();if(stops.isEmpty())return out;
       var result=assessments.simulate(sub.subject(),snap.revision(),snap.state());
       for(int i=0;i<stops.size();i+=20)for(var row:reports.report(sub.subject(),snap,stops.subList(i,Math.min(stops.size(),i+20)),result,true)){
           Stop stop=(Stop)row.get("stop");out.set(stop.id(),EventChecklist.normalize(json,row,old.path(stop.id())));}
       return out;
    }
    private boolean active(Sub s){return Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from mcp_event_subscription s join assistant_grant g on s.grant_id=g.id where s.id=? and s.expires_at>? and g.deadline>?)",Boolean.class,s.id(),System.currentTimeMillis(),System.currentTimeMillis()));}
    private String dedupe(Sub s,LocalDate today,String scope,JsonNode rows){return AssistantGrants.hash(s.subject()+"|"+s.url()+"|"+today+"|"+scope+"|"+json.writeValueAsString(rows));}
    private void enqueue(Sub s,String id,String dedupe,Map<String,Object> data,long now){
        var event=new LinkedHashMap<String,Object>();event.put("eventId",id);event.put("name",s.name());event.put("timestamp",Instant.ofEpochMilli(now).toString());event.put("data",data);event.put("cursor",null);
        String body=json.writeValueAsString(event);
        if(body.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>256*1024){
            var bounded=new LinkedHashMap<String,Object>(data);String field=s.name().equals(CHANGE)?"changes":"stops";
            var list=(List<?>)data.get(field);int n=list.size();
            do{n/=2;bounded.put(field,List.copyOf(list.subList(0,n)));bounded.put("omittedCount",list.size()-n);event.put("data",bounded);body=json.writeValueAsString(event);}
            while(n>0&&body.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>256*1024);
        }
        // 同一回调、同日、同组同清单状态跨两种事件去重；重试仍沿用 eventId。
        db.update("insert into mcp_event_delivery(id,subscription_id,body,dedupe_key,next_try,created_at) values(?,?,?,?,?,?) on conflict do nothing",id,s.id(),body,dedupe,now,now);
    }
    private void check(Sub sub,long now){
        if(!active(sub))return;
        ZonedDateTime clock=Instant.ofEpochMilli(now).atZone(ZoneId.of(sub.filters().timeZone()));LocalDate today=clock.toLocalDate();
        var snap=workspaces.load(sub.subject());if(snap.state()==null)return;
        List<Stop> all=scope(snap.state(),sub.filters());
        var groups=all.stream().collect(Collectors.groupingBy(t->group(t,sub.filters()),TreeMap::new,Collectors.toList()));
        int min=EventChecklist.threshold(sub.filters().minimumPriority());
        JsonNode old=json.readTree(sub.baseline()==null?"{}":sub.baseline());
        if(sub.name().equals(CHANGE)){
            var upcoming=all.stream().filter(t->!t.end().isBefore(today)&&!t.start().isAfter(today.plusDays(90))).toList();
            var current=snapshot(sub,snap,upcoming,old);
            // 先检测、再原子更新基线与 outbox，防止进程崩溃造成漏发。
            tx.executeWithoutResult(t->{if(!active(sub))return;
                if(sub.baseline()!=null){var changes=EventChecklist.changes(old,current,min);
                    for(var g:groups.entrySet()){
                        Set<String> ids=g.getValue().stream().map(Stop::id).collect(Collectors.toSet());var diff=changes.stream().filter(x->ids.contains(x.get("stopId"))).toList();if(diff.isEmpty())continue;
                        JsonNode rows=groupRows(json,current,g.getValue());String key=dedupe(sub,today,g.getKey(),rows);
                        var data=Map.<String,Object>of("scopeKey",g.getKey(),"dedupeKey",key,"minimumPriority",sub.filters().minimumPriority(),"changes",diff);
                        enqueue(sub,AssistantGrants.hash(sub.id()+"|"+key),key,data,now);
                    }}
                db.update("update mcp_event_subscription set baseline=?,checked_at=? where id=?",json.writeValueAsString(current),now,sub.id());
            });
        }else if(clock.getHour()>=8){
            for(var g:groups.entrySet()){
                LocalDate start=g.getValue().stream().map(Stop::start).min(LocalDate::compareTo).orElseThrow();
                if(!EventChecklist.due(today,start,sub.filters().leadDays()))continue;int days=(int)(start.toEpochDay()-today.toEpochDay());
                String slot=AssistantGrants.hash(g.getKey()+"|"+start+"|"+days);
                if(Boolean.TRUE.equals(db.queryForObject("select exists(select 1 from mcp_event_slot where subscription_id=? and slot_key=?)",Boolean.class,sub.id(),slot)))continue;
                var current=snapshot(sub,snap,g.getValue(),old);var items=EventChecklist.eligibleItems(current,min);if(items.isEmpty())continue;
                String key=dedupe(sub,today,g.getKey(),current);
                var data=Map.<String,Object>of("scopeKey",g.getKey(),"dedupeKey",key,"minimumPriority",sub.filters().minimumPriority(),"departureDate",start.toString(),"leadDays",days,"reminderNumber",sub.filters().leadDays().indexOf(days)+1,"reminderCount",sub.filters().leadDays().size(),"stops",items);
                tx.executeWithoutResult(t->{if(!active(sub))return;
                    int inserted=db.update("insert into mcp_event_slot(subscription_id,slot_key) values(?,?) on conflict do nothing",sub.id(),slot);
                    if(inserted==1)enqueue(sub,AssistantGrants.hash(sub.id()+"|"+slot),key,data,now);
                });
            }
        }
    }
    @Scheduled(fixedDelayString="${mcp.events.check-ms:300000}",initialDelay=30000,scheduler="mcpEventScheduler")
    void scan(){scanAt(System.currentTimeMillis());}
    void scanAt(long now){
        db.update("delete from mcp_event_subscription where expires_at<=?",now);
        var list=db.query("select s.* from mcp_event_subscription s join assistant_grant g on s.grant_id=g.id where s.expires_at>? and g.deadline>? order by s.checked_at,case when s.event_name='trip.checklist_changed' then 0 else 1 end limit 100",this::sub,now,now);
        for(var s:list)try{check(s,now);db.update("update mcp_event_subscription set checked_at=? where id=?",now,s.id());}catch(RuntimeException e){db.update("update mcp_event_subscription set checked_at=? where id=?",now,s.id());org.slf4j.LoggerFactory.getLogger(McpEvents.class).warn("MCP event evaluation failed ({})",e.getClass().getSimpleName());}
    }
    private boolean stillDue(Sub sub,String body){
        if(!sub.name().equals(DEPARTURE))return true;
        var data=json.readTree(body).path("data");String group=data.path("scopeKey").asString("");
        LocalDate expected=LocalDate.parse(data.path("departureDate").asString());int lead=data.path("leadDays").asInt(-1);
        LocalDate today=LocalDate.now(ZoneId.of(sub.filters().timeZone()));
        if(lead<0||!today.equals(expected.minusDays(lead)))return false;
        var snap=workspaces.load(sub.subject());if(snap.state()==null)return false;
        return scope(snap.state(),sub.filters()).stream().filter(t->group(t,sub.filters()).equals(group)).map(Stop::start).min(LocalDate::compareTo).filter(expected::equals).isPresent();
    }
    @Scheduled(fixedDelayString="${mcp.events.delivery-ms:15000}",initialDelay=30000,scheduler="mcpEventScheduler")
    void deliver(){long now=System.currentTimeMillis();
        List<Delivery> rows=db.query("select d.id,d.subscription_id,d.body,d.attempts,s.event_name,s.callback_url,s.signing_secret from mcp_event_delivery d join mcp_event_subscription s on s.id=d.subscription_id join assistant_grant g on g.id=s.grant_id where d.status='pending' and d.next_try<=? and s.expires_at>? and g.deadline>? order by d.next_try limit 20",(r,i)->new Delivery(r.getString(1),r.getString(2),r.getString(3),r.getInt(4),r.getString(5),r.getString(6),r.getString(7)),now,now,now);
        for(var d:rows){
            int attempt=d.attempts()+1;
            // 领取租约；进程在发送后崩溃也能使用同一 id 重试。
            if(db.update("update mcp_event_delivery set attempts=?,next_try=? where id=? and attempts=? and status='pending'",attempt,now+120000,d.id(),d.attempts())!=1)continue;
            int status=0;
            try{
                var current=db.query("select s.* from mcp_event_subscription s join assistant_grant g on g.id=s.grant_id where s.id=? and s.expires_at>? and g.deadline>?",this::sub,d.subId(),System.currentTimeMillis(),System.currentTimeMillis()).stream().findFirst().orElse(null);
                if(current==null)continue; // 撤销与过期停止推送。
                if(!stillDue(current,d.body())){db.update("update mcp_event_delivery set status='expired' where id=?",d.id());continue;}
                status=webhook.post(current.url(),webhook.decrypt(current.secret()),current.id(),d.id(),d.body().getBytes(java.nio.charset.StandardCharsets.UTF_8)).status();
            }catch(IOException|RuntimeException e){org.slf4j.LoggerFactory.getLogger(McpEvents.class).warn("MCP event delivery retry ({})",e.getClass().getSimpleName());}
            if(status>=200&&status<300)db.update("update mcp_event_delivery set status='sent' where id=?",d.id());
            else if(status==410)db.update("delete from mcp_event_subscription where id=?",d.subId());
            else if(attempt>=MAX_ATTEMPTS||status==413||status>=400&&status<500&&status!=408&&status!=429)db.update("update mcp_event_delivery set status='failed' where id=?",d.id());
            else db.update("update mcp_event_delivery set next_try=? where id=?",System.currentTimeMillis()+Math.min(3600000L,30000L*(1L<<attempt)),d.id());
        }
    }
}
