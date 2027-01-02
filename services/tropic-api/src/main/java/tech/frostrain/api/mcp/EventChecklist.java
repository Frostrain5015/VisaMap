package tech.frostrain.api.mcp;

import java.time.*;
import java.util.*;
import tech.frostrain.api.travel.Stop;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** 对正式 TripReport 结果提取稳定的行前清单状态。不要比较时间戳、坐标、原始预报或字典顺序。 */
final class EventChecklist {
    private EventChecklist(){}
    static int rank(String severity){return switch(severity){case "red"->2;case "yellow"->1;default->0;};}
    static int threshold(String minimum){return switch(minimum){case "any"->0;case "yellow"->1;case "red"->2;default->throw new IllegalArgumentException("Unknown priority");};}
    static Map<String,Object> item(String severity,Object detail){return Map.of("priority",severity,"detail",detail);}
    static ObjectNode normalize(JsonMapper json,Map<String,Object> row,JsonNode previous){
        Stop stop=(Stop)row.get("stop");ObjectNode out=json.createObjectNode();
        out.put("stopId",stop.id());out.put("city",stop.city());out.put("code",stop.code());out.put("start",stop.start().toString());out.put("end",stop.end().toString());
        if(stop.tripId()!=null)out.put("tripId",stop.tripId());
        ObjectNode items=out.putObject("items");var entry=json.valueToTree(row.get("entry"));String status=entry.path("status").asString("unknown");
        String priority=switch(status){case "domestic","eligible"->"pass";case "unknown","conditionally_available"->"yellow";default->"red";};
        var detail=new TreeMap<String,Object>();detail.put("status",status);
        for(String k:List.of("kind","documentId","quota","notes"))if(entry.has(k))detail.put(k,entry.get(k));
        if(entry.has("gaps"))detail.put("unresolved",entry.path("gaps"));
        else if(entry.path("conditions").isArray())detail.put("unresolved",entry.path("conditions").values().stream()
            .filter(x->!Set.of("pass","not_applicable").contains(x.path("state").asString("")))
            .map(x->Map.of("code",x.path("code").asString(""),"state",x.path("state").asString(""),"message",x.path("message").asString(""))).toList());
        items.set("entry",json.valueToTree(item(priority,detail)));
        if(row.containsKey("payment")){JsonNode payment=json.valueToTree(row.get("payment"));items.set("payment",json.valueToTree(item(payment.path("severity").asString("neutral"),Map.of("summary",payment.path("summary").asString(""),"detail",payment.path("detail").asString("")))));}
        if(row.containsKey("advisory")){JsonNode advisory=json.valueToTree(row.get("advisory"));items.set("safety",json.valueToTree(item(advisory.path("severity").asString("neutral"),Map.of("grade",advisory.path("grade").asString(""),"summary",advisory.path("summary").asString("")))));}
        var weather=json.valueToTree(row.get("weather"));String coverage=weather.path("coverage").asString("unavailable");
        if(coverage.equals("unavailable")){
            // 外部服务故障不能制造风险消失的假事件。
            JsonNode old=previous.path("items").path("weather");if(!old.isMissingNode())items.set("weather",old);
        }else{
            var severe=weather.path("severe").values().stream().map(JsonNode::asString).sorted().toList();
            var rain=weather.path("rain").values().stream().map(JsonNode::asString).sorted().toList();
            if(!severe.isEmpty())items.set("weather",json.valueToTree(item("red",Map.of("severeDates",severe))));
            else if(rain.size()>=4)items.set("weather",json.valueToTree(item("yellow",Map.of("rainDates",rain))));
            else items.set("weather",json.valueToTree(item("pass",Map.of("risk","none"))));
        }
        var completed=json.valueToTree(row.get("completedPersonalTasks"));
        items.set("personalTasks",json.valueToTree(item("neutral",completed.values().stream().map(JsonNode::asString).sorted().toList())));
        return out;
    }
    static List<Map<String,Object>> changes(JsonNode old,JsonNode current,int min){
        var out=new ArrayList<Map<String,Object>>();
        for(var field:current.properties()){
            String id=field.getKey();JsonNode after=field.getValue(),before=old.path(id);
            if(before.isMissingNode())continue; // 初次观察新行程只建基线。
            Set<String> categories=new TreeSet<>(after.path("items").propertyNames());categories.addAll(before.path("items").propertyNames());
            for(String cat:categories){JsonNode prev=before.path("items").path(cat),next=after.path("items").path(cat);
                int maxPriority=Math.max(rank(prev.path("priority").asString("")),rank(next.path("priority").asString("")));
                if(prev.equals(next)||maxPriority<min||(cat.equals("weather")&&maxPriority==0))continue;
                var change=new LinkedHashMap<String,Object>();change.put("stopId",id);change.put("city",after.path("city").asString(""));change.put("category",cat);
                change.put("before",prev.isMissingNode()?null:prev);change.put("after",next.isMissingNode()?null:next);out.add(change);
            }
        }
        return out;
    }
    static List<JsonNode> eligibleItems(JsonNode rows,int min){
        return rows.values().stream().filter(s->min==0||s.path("items").values().stream().anyMatch(i->rank(i.path("priority").asString(""))>=min)).toList();
    }
    static boolean due(LocalDate today,LocalDate start,List<Integer> leadDays){
        long days=start.toEpochDay()-today.toEpochDay();return days>=0&&days<=90&&leadDays.contains((int)days);
    }
}
