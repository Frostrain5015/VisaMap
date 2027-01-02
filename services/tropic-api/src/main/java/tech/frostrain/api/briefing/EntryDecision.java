package tech.frostrain.api.briefing;

import java.util.*;
import tech.frostrain.api.eligibility.Engine.Destination;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 从同一次规则求值提取主路径、缺口与依据，供助手查询、写入影响和逐站报告共用。 */
public final class EntryDecision {
    private EntryDecision(){}
    private static int rank(Map<String,Object> p){
        if(p.containsKey("reason"))return 100;
        if(p.containsKey("stayExceeded"))return 1;
        if(p.containsKey("missingDocument"))return p.get("authorizationId")!=null?5:6;
        if("required_action".equals(p.get("state")) && p.get("kind") instanceof JsonNode kind && "held_authorization".equals(kind.asString()))return 9;
        return switch(String.valueOf(p.get("state"))){
            case "eligible" -> 0;
            case "conditionally_available" -> 1;
            case "required_action" -> p.containsKey("credentialRequirement")?2:3;
            case "unknown" -> 4;
            default -> 8;
        };
    }
    public static Map<String,Object> path(Destination row){
        if(row==null)return Map.of("state","missing_document");
        return row.paths().stream().filter(p->Boolean.TRUE.equals(p.get("enabled"))&&!p.containsKey("reason"))
            .min(Comparator.comparingInt(EntryDecision::rank)).orElse(Map.of("state","unknown"));
    }
    private static void gap(List<Object> gaps,String code,String state,String message){
        var item=Map.of("code",code,"state",state,"message",message);
        if(!gaps.contains(item))gaps.add(item);
    }
    public static Map<String,Object> describe(Destination row,JsonMapper json,boolean detail){
        if(row!=null && "CN".equals(row.destinationId()))
            return Map.of("state","domestic","status","domestic","gaps",List.of(),"alternatives",List.of());
        var selected=path(row);
        JsonNode p=json.valueToTree(selected);
        String status=p.path("state").asString();
        var out=new LinkedHashMap<String,Object>();
        var gaps=new ArrayList<Object>();
        var alternatives=new ArrayList<Object>();
        var refs=new LinkedHashSet<String>();
        var limits=new TreeSet<Long>();
        var types=new LinkedHashSet<String>();
        var recommended=new LinkedHashMap<String,Object>();
        for(String key:List.of("kind","documentId","purposeId","credentialRequirement","authorizationId"))
            if(p.hasNonNull(key))recommended.put(key,selected.get(key));
        for(String key:List.of("kind","documentId","mapStatus","coverage","notes","credentialRequirement"))
            if(p.hasNonNull(key)&&(!p.path(key).isArray()||!p.path(key).isEmpty()))out.put(key,selected.get(key));
        if(p.has("missingDocument"))gap(gaps,"document."+p.path("missingDocument").asString(),"not_recorded",
            "missing_expiry".equals(p.path("missingDocument").asString())?"证件有效期未录入":"证件未录入或未选用");
        boolean permit="permit".equals(p.path("documentId").asString("")) && p.has("credentialRequirement");
        boolean held=false;
        for(var ref:p.path("sourceIds"))refs.add(ref.asString());
        for(var type:p.path("requiredAuthorizationTypeIds"))types.add(type.asString());
        if(row!=null)for(var option:row.paths()){
            if(option==selected)continue;
            JsonNode alt=json.valueToTree(option);
            if(alt.has("reason")){
                if(alt.path("kind").asString("").equals("visa_free")){
                    alternatives.add(Map.of("purpose","transit","state","not_applicable","reason",alt.path("reason"),
                        "documentId",alt.path("documentId"),"notes",alt.path("notes")));
                    for(var ref:alt.path("sourceIds"))refs.add(ref.asString());
                }
                continue;
            }
            // 通行证办理路径自身不含停留上限，取同目的签注路线公布的固定上限。
            if(permit && "permit".equals(alt.path("documentId").asString(""))){
                for(var type:alt.path("requiredAuthorizationTypeIds"))types.add(type.asString());
                for(var ref:alt.path("sourceIds"))refs.add(ref.asString());
                boolean recorded=alt.hasNonNull("authorizationId");
                held|=recorded;
                if(recorded&&!alt.path("enabled").asBoolean())gap(gaps,"authorization.excluded","excluded","当前未计入已录入签注");
                for(var c:alt.path("conditions")){
                    if(c.has("maxDays")&&"path".equals(c.path("target").path("kind").asString("")))limits.add(c.path("maxDays").asLong());
                    if(recorded&&"fail".equals(c.path("state").asString())&&c.path("code").asString().startsWith("authorization."))
                        gap(gaps,c.path("code").asString(),"fail",c.path("message").asString());
                }
            }
        }
        if(!types.isEmpty()&&!held)out.put("requiredAuthorizationTypeIds",types);
        if(permit&&!held)gap(gaps,"authorization.present","not_recorded",p.path("credentialRequirement").path("name").asString()+"未录入");
        if(p.has("credentialRequirement")&&!held)gap(gaps,"credential.required","required_action",p.path("credentialRequirement").path("name").asString("")+"须在出行前办妥");
        for(var c:p.path("conditions")){
            String state=c.path("state").asString();
            if("not_applicable".equals(state))continue;
            if(c.has("maxDays"))limits.add(c.path("maxDays").asLong());
            if(!"pass".equals(state))gap(gaps,c.path("code").asString(),state,c.path("message").asString());
        }
        if(p.has("actualDays")){
            out.put("entryOn",selected.get("entryOn"));
            out.put("exitOn",selected.get("exitOn"));
            long days=p.path("actualDays").asLong();
            var stay=new LinkedHashMap<String,Object>();
            stay.put("actual",days);
            stay.put("max",limits.isEmpty()?null:limits.first());
            stay.put("exceeded",limits.isEmpty()?null:days>limits.first());
            if(!limits.isEmpty()&&days>limits.first()){
                status="not_applicable";
                gap(gaps,"stay.limit","fail","本次入境最多允许停留"+limits.first()+"天。");
            }
            out.put("stay",stay);
        }
        if(gaps.isEmpty()&&"required_action".equals(status))gap(gaps,"application.required",status,
            "arrival".equals(p.path("kind").asString(""))?"需办理落地签":"需提前办理入境手续");
        if(gaps.isEmpty()&&"unknown".equals(status))gap(gaps,"policy.coverage","unknown","缺少适用的入境规则");
        out.put("state",status);out.put("status",status);
        out.put("recommended",status.equals("not_applicable")||recommended.isEmpty()?null:recommended);
        out.put("gaps",gaps);out.put("alternatives",alternatives);out.put("sourceIds",refs);
        if(detail&&row!=null)out.put("paths",row.paths().stream().filter(x->Boolean.TRUE.equals(x.get("enabled"))).toList());
        return out;
    }
}
