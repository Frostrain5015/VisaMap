package tech.frostrain.api.briefing;

import java.util.*;
import java.time.*;
import java.util.concurrent.*;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClientException;
import tech.frostrain.api.eligibility.Assessments;
import tech.frostrain.api.eligibility.Engine.Destination;
import tech.frostrain.api.identity.AssistantGrants;
import tech.frostrain.api.places.Guide;
import tech.frostrain.api.travel.Plans;
import tech.frostrain.api.travel.Stop;
import tech.frostrain.api.workspace.WorkspaceService.Snapshot;
import tools.jackson.databind.json.JsonMapper;

/** 行前报告、差异查询和邮件订阅共享判断；天气超时仅影响对应站点。 */
@Service
public class TripReport {
    private final Guide guide;
    private final Briefings briefs;
    private final TravelChecks checks;
    private final Plans plans;
    private final JsonMapper json;
    private final Semaphore capacity=new Semaphore(8);
    public TripReport(Guide guide,Briefings briefs,TravelChecks checks,Plans plans,JsonMapper json){
        this.guide=guide;this.briefs=briefs;this.checks=checks;this.plans=plans;this.json=json;
    }
    public static Map<String,Object> path(Destination row){
        if(row==null)return Map.of("state","missing_document");
        return row.paths().stream().filter(p->Boolean.TRUE.equals(p.get("enabled")))
            .min(Comparator.comparingInt(p->Objects.equals(p.get("id"),row.suggestedPathId())?0:
                switch(String.valueOf(p.get("state"))){
                    case "eligible"->1;case "conditionally_available"->2;case "required_action"->3;case "unknown"->4;default->5;
                })).orElse(Map.of("state","unknown"));
    }
    public Map<String,Object> entry(Stop stop,Assessments.Response result){
        var out=new LinkedHashMap<String,Object>();
        var p=path(result.itinerary().get(stop.id()));
        out.put("status","CN".equals(stop.code())?"domestic":p.get("state"));
        for(String key:List.of("kind","mapStatus","coverage","sourceIds","conditions","notes","requiredAuthorizationTypeIds","documentId"))
            if(p.containsKey(key))out.put(key,p.get(key));
        if(result.stopQuotas().containsKey(stop.id()))out.put("quota",result.stopQuotas().get(stop.id()));
        return out;
    }
    public Object payment(String code,List<String> tools) {
        var profile=guide.methods(code);
        return Map.of("assessment",checks.payment(code,tools),"profile",profile.isMissingNode()?Map.of():profile);
    }
    public Map<String,Object> weather(long city,LocalDate start,LocalDate end){
        if(!capacity.tryAcquire())return Map.of("coverage","unavailable");
        try {return TravelChecks.weather(briefs.weather(city),start,end);}
        catch(RestClientException|org.springframework.web.server.ResponseStatusException ex){return Map.of("coverage","unavailable");}
        finally{capacity.release();}
    }
    public List<Map<String,Object>> report(String owner,Snapshot snap,List<Stop> stops,Assessments.Response result,boolean compact){
        if(stops.size()>20)throw new IllegalArgumentException("请按行程或站点缩小范围，每次最多 20 站");
        var forecasts=new HashMap<String,CompletableFuture<Map<String,Object>>>();
        var now=LocalDate.now(ZoneId.of("Asia/Shanghai"));
        try(var executor=Executors.newVirtualThreadPerTaskExecutor()){
            for(var t:stops) if(!t.start().isAfter(now.plusDays(16))&&!t.end().isBefore(now))
                forecasts.put(t.id(),CompletableFuture.supplyAsync(()->weather(t.cityId(),t.start(),t.end()),executor));
            var rows=new ArrayList<Map<String,Object>>();
            for(var t:stops){
                var row=new LinkedHashMap<String,Object>();
                row.put("stop",t);
                row.put("entry",entry(t,result));
                if(!"CN".equals(t.code())) {
                    row.put("payment",checks.payment(t.code(),snap.state().tools()));
                    var advisory=guide.advisory(t.code());
                    if(!advisory.isMissingNode())row.put("advisory",advisory);
                }
                var weather=forecasts.containsKey(t.id())?forecasts.get(t.id()).join():Map.<String,Object>of("coverage","outside");
                var summary=new LinkedHashMap<>(weather);
                for(String field:List.of("days","fetchedAt","timezone","source"))summary.remove(field);
                row.put("weather",summary);
                // 摘要不含拉取时间、随机 ID 或原始温度微小波动。
                row.put("fingerprint",AssistantGrants.hash(json.writeValueAsString(row)));
                if(!compact)row.put("weather",weather);
                row.put("completedPersonalTasks",plans.completed(owner,t.id()));
                rows.add(row);
            }
            return rows;
        }
    }
}
