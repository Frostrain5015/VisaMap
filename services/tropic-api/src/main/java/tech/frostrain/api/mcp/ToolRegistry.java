package tech.frostrain.api.mcp;

import java.util.*;
import org.springframework.context.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.client.RestClientException;
import io.modelcontextprotocol.server.McpStatelessServerFeatures.SyncToolSpecification;
import io.modelcontextprotocol.spec.McpSchema.*;
import tech.frostrain.api.identity.AssistantGrants;
import tech.frostrain.api.identity.AssistantGrants.Grant;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 工具声明同时定义访问级别、参数白名单和客户端可读的 JSON Schema。 */
@Configuration
public class ToolRegistry {
    static final String DELETE_HELP="删除单站传 replaceStopId + stops:[]，删除整组传 tripId + stops:[]，两个 ID 不可同时传，已归档站点不可覆盖";
    private final Set<String> writes=new HashSet<>();
    boolean writes(String name){return writes.contains(name);}
    private final AssistantGrants grants;
    private final TravelTools tools;
    private final JsonMapper json;
    public ToolRegistry(AssistantGrants grants,TravelTools tools,JsonMapper json){
        this.grants=grants;this.tools=tools;this.json=json;
    }
    private Map<String,Object> field(String key){
        return switch(key){
            case "start","end","validFrom","validUntil"->Map.of("type","string","format","date");
            case "cityId","daysBefore","offset"->Map.of("type","integer","minimum",key.equals("offset")?0:1,
                "maximum",key.equals("daysBefore")?90:9007199254740991L);
            case "purpose"->Map.of("type","string","enum",List.of("tourism","transit"));
            case "symbols"->Map.of("type","array","minItems",1,"maxItems",50,"items",Map.of("type","string","maxLength",3));
            case "cursor"->Map.of("type","string","maxLength",10000);
            case "detail","all","sameEntry","reachableOnly","excludeVisited","enabled","completed"->Map.of("type","boolean");
            case "codes"->Map.of("type","array","minItems",1,"maxItems",10,"items",field("code"));
            case "stops"->Map.of("type","array","maxItems",50,"items",schema("cityId! start! end! siteId stopId sameEntry"));
            case "previous","versions"->Map.of("type","object","additionalProperties",Map.of("type","string"));
            case "allowance"->Map.of("type","string","enum",List.of("single","multiple"));
            default->Map.of("type","string","minLength",1,"maxLength",200);
        };
    }
    private Map<String,Object> schema(String fields){
        var props=new LinkedHashMap<String,Object>();
        var required=new ArrayList<String>();
        for(String token:fields.split(" ")){
            if(token.isEmpty())continue;
            String key=token.replace("!","");
            props.put(key,field(key));
            if(token.endsWith("!"))required.add(key);
        }
        return Map.of("type","object","properties",props,"required",required,"additionalProperties",false);
    }

    private boolean valid(JsonNode value,JsonNode schema){
        if(value==null||value.isNull())return false;
        return switch(schema.path("type").asString("")){
            case "integer"->value.isIntegralNumber()&&value.canConvertToLong()&&value.asLong()>=schema.path("minimum").asLong()
                &&value.asLong()<=schema.path("maximum").asLong();
            case "boolean"->value.isBoolean();
            case "string"->value.isString()&&!value.asString().isBlank()&&value.asString().length()<=schema.path("maxLength").asInt(200)
                &&(!schema.has("enum")||schema.path("enum").values().contains(value));
            case "array"->value.isArray()&&value.size()>=schema.path("minItems").asInt(0)&&value.size()<=schema.path("maxItems").asInt()
                &&value.values().stream().allMatch(item->valid(item,schema.path("items")));
            case "object"->value.isObject()&&schema.path("required").values().stream().allMatch(k->value.has(k.asString()))
                &&value.properties().stream().allMatch(e->valid(e.getValue(),schema.path("properties").has(e.getKey())?
                    schema.path("properties").path(e.getKey()):schema.path("additionalProperties")));
            default->false;
        };
    }
    static Map<String,Object> permissionError(AssistantGrants grants,boolean denied,boolean write){
        return Map.of("code",denied?"insufficient_scope":"invalid_token","actual",denied?"read":"none",
            "required",write?"full":"read","action",denied?"request_consent":"refresh_or_reconnect",
            "url",grants.origin()+"/?connections","message",denied?"只读连接无写入权限，请本人授权完全访问":"令牌已失效，请刷新或重新连接");
    }
    private CallToolResult error(String message){
        return CallToolResult.builder().isError(true).addTextContent(message).build();
    }
    private SyncToolSpecification define(String name,String desc,String fields,boolean write){
        if(write)writes.add(name);
        var spec=schema(fields);
        JsonNode constraints=json.valueToTree(spec);
        var tool=Tool.builder().name(name).description(desc).inputSchema(spec)
            .annotations(new ToolAnnotations(desc,!write,write&&!Set.of("create_trip_draft","record_visit","add_favorite").contains(name),!write||name.equals("add_favorite"),true,null)).build();
        return new SyncToolSpecification(tool,(context,request)->{
            var grant=(Grant)context.get("grant");
            if(grant==null||!grants.allow(grant,name,write)){
                boolean denied=grant!=null&&write&&grants.isReadOnly(grant);
                var failure=permissionError(grants,denied,write);
                return CallToolResult.builder().isError(true).structuredContent(failure).addTextContent(json.writeValueAsString(failure)).build();
            }
            try{
                JsonNode args=json.valueToTree(Objects.requireNonNullElse(request.arguments(),Map.of()));
                if(!valid(args,constraints))return error(name.equals("propose_trip_changes")?DELETE_HELP:"参数不符合工具定义");
                Object result=tools.call(grant,name,args);
                var out=new LinkedHashMap<String,Object>();
                out.put("result",result);
                String body=json.writeValueAsString(out);
                return CallToolResult.builder().structuredContent(json.readValue(body,new tools.jackson.core.type.TypeReference<Map<String,Object>>(){})).addTextContent(body).isError(false).build();
             }catch(ResponseStatusException e){
                if(e.getStatusCode().value()==403&&write){
                    var failure=permissionError(grants,grants.isReadOnly(grant),true);
                    return CallToolResult.builder().isError(true).structuredContent(failure).addTextContent(json.writeValueAsString(failure)).build();
                }
                return error(e.getStatusCode().value()==409?"档案已更新，请重新读取":"请检查旅行档案与请求参数");}
            catch(RestClientException e){return error("外部数据暂不可用，请稍后重试");}
            catch(IllegalArgumentException e){return error(e.getMessage()!=null&&e.getMessage().matches("[\\p{IsHan}].{1,90}")?e.getMessage():"请检查参数与日期");}
            catch(java.time.DateTimeException|tools.jackson.core.JacksonException e){
                org.slf4j.LoggerFactory.getLogger(ToolRegistry.class).warn("工具参数转换失败 {} ({})",name,e.getClass().getSimpleName());
                return error("请检查参数与日期");}
            catch(RuntimeException e){
                org.slf4j.LoggerFactory.getLogger(ToolRegistry.class).warn("工具执行失败 {} ({})",name,e.getClass().getSimpleName());
                return error("请求未完成，请稍后重试");
            }
        });
    }
    private SyncToolSpecification read(String name,String desc,String args){return define(name,desc,args,false);}
    private SyncToolSpecification write(String name,String desc,String args){return define(name,desc,args,true);}
    @Bean
    List<SyncToolSpecification> travelSpecifications(){
        String location="code cityId",dates="start end",trip="tripId stopId";
        String plan="name tripId replaceStopId stops!";
        String instructions=" 传完整站点列表，tripId 替换整组，replaceStopId 替换单站，保留站点传 stopId，连续同一次入境传 sameEntry";
        return List.of(
            read("get_travel_profile","证件有效期、常住城市与支付工具摘要",""),
            read("list_visas","签证与根据已记录使用情况计算的剩余次数",""),
            read("get_travel_history","按日期查询已走过的站点，每页 50 条",dates+" offset"),
            read("get_travel_stats","统计去重天数、城市及目的地",dates),
            read("list_favorites","收藏的景点，每页 50 条","offset"),
            read("search_places","按名称或别名搜索地区、城市、景点，取得 cityId 或 siteId","query!"),
            read("get_destination","查询目的地与热门景点，传 code 或 cityId",location),
            read("get_travel_advisory","查询本地发布的安全提醒，传 code 或 cityId",location),
            read("get_weather","指定城市和日期的天气预报及覆盖情况","cityId! "+dates),
            read("get_payment_guide","查询个人支付工具适配情况，传 code 或 cityId",location),
            read("get_exchange_rate","按基准币种查询汇率，默认常用币种，symbols 如 [\"HKD\",\"MOP\"]，all:true 获取全表","symbols all"),
            read("check_entry","按 stopId 核对计划中的单次入境，或传 code/cityId 与起止日期独立查询，默认旅游，过境传 purpose=transit，完整路径传 detail:true",location+" "+dates+" stopId purpose detail"),
            read("compare_destinations","比较最多十个目的地的入境条件","codes! "+dates),
            read("find_destinations","筛选目的地，默认仅可达，每页 50 条",dates+" region kind reachableOnly excludeVisited offset"),
            read("get_stay_quota","查询累计停留额度和逐站峰值",""),
            read("simulate_visa","模拟新增某类签证后的额外可达目的地，typeId 来自入境路径","typeId! validFrom! validUntil! allowance! start end offset"),
            read("simulate_trip","推演改期和后续影响，不保存。"+instructions,plan),
            read("list_trips","查询行程分组与未分组站点，每页 50 条","offset"),
            read("get_trip","按分组或站点读取计划，每页 50 条",trip+" offset"),
            read("get_trip_briefing","逐站汇总入境、支付、预警与天气，最多 20 站",trip),
            read("get_trip_checklist","行前清单及已完成个人事项，最多 20 站",trip),
            read("get_trip_changes","传同范围上次 cursor 或 previous（旧 versions），省略则建立基线",trip+" previous versions cursor"),
            read("list_reminders","查看逐站提醒与邮件订阅状态",trip),
            write("create_trip_draft","立即新增行程，连续同一次入境传 sameEntry","name stops!"),
            write("propose_trip_changes","立即保存行程改动。"+DELETE_HELP+"。"+instructions,plan),
            write("record_visit","立即补录已走过的旅行","stops!"),
            write("add_favorite","收藏已搜索到的景点","siteId!"),
            write("complete_task","标记个人准备事项，不改变规则核验结果","stopId! title! completed"),
            write("schedule_reminder","设置指定站点提前 1 至 90 天提醒，邮件渠道由本人开启","stopId! daysBefore!"),
            write("cancel_reminder","取消该站的出发提醒","stopId!"),
            write("subscribe_changes","订阅或取消未来 30 天行前清单变化，须先开通邮件","enabled!")
        );
    }
}
