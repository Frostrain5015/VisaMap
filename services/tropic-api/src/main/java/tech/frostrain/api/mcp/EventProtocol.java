package tech.frostrain.api.mcp;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.stereotype.Component;
import org.springframework.web.util.ContentCachingResponseWrapper;
import tech.frostrain.api.identity.AssistantGrants;
import tech.frostrain.api.identity.AssistantGrants.Grant;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** 在现有 Spring AI 无状态 MCP 传输中加入 Events 扩展，不改变既有 31 个工具的执行路径。 */
@Component
public class EventProtocol {
    private final ToolRegistry registry;
    private final McpEvents events;private final AssistantGrants grants;private final JsonMapper json;
    public EventProtocol(ToolRegistry registry,McpEvents events,AssistantGrants grants,JsonMapper json){this.registry=registry;this.events=events;this.grants=grants;this.json=json;}
    public void handle(HttpServletRequest req,HttpServletResponse res,FilterChain chain,Grant grant)throws IOException,ServletException{
        byte[] body=req.getInputStream().readNBytes(65537);if(body.length>65536){res.setStatus(413);return;}
        var replay=new ReplayRequest(req,body);JsonNode message;
        try{message=json.readTree(body);}catch(RuntimeException bad){chain.doFilter(replay,res);return;}
        if(message==null||!message.isObject()){chain.doFilter(replay,res);return;}
        String method=message.path("method").asString("");
        // 旧版 tropic 使用 MCP 工具错误。显式细分范围的客户端可凭挑战重新发起授权。
        if("tools/call".equals(method)&&"read".equals(grant.mode())&&!"tropic".equals(grant.requested())
                &&registry.writes(message.path("params").path("name").asString(""))){
            res.setStatus(403);res.setContentType("application/json");
            res.setHeader("WWW-Authenticate","Bearer error=\"insufficient_scope\", scope=\"tropic:read tropic:write\", resource_metadata=\""+grants.origin()+"/.well-known/oauth-protected-resource/mcp\"");
            res.getOutputStream().write(json.writeValueAsBytes(ToolRegistry.permissionError(grants,true,true)));
            return;
        }
        if(McpEvents.method(method)){
            JsonNode id=message.path("id");if(id.isMissingNode()||!"2.0".equals(message.path("jsonrpc").asString(""))){res.setStatus(400);return;}
            if(!grants.allow(grant,method,false)){res.setStatus(401);return;}
            var reply=new LinkedHashMap<String,Object>();reply.put("jsonrpc","2.0");reply.put("id",id);
            try{Object result=switch(method){case "events/list"->events.events();case "events/subscribe"->events.subscribe(grant,message.path("params"));default->events.unsubscribe(grant,message.path("params"));};reply.put("result",result);}
            catch(McpEvents.CallbackError e){reply.put("error",Map.of("code",-32015,"message","Callback endpoint verification failed","data",Map.of("reason","challenge_failed")));}
            catch(IllegalArgumentException|java.time.DateTimeException e){reply.put("error",Map.of("code",-32602,"message","Invalid event subscription parameters"));}
            catch(RuntimeException e){org.slf4j.LoggerFactory.getLogger(EventProtocol.class).warn("MCP event operation failed ({})",e.getClass().getSimpleName());reply.put("error",Map.of("code",-32603,"message","Event operation failed"));}
            res.setStatus(200);res.setContentType("application/json");res.getOutputStream().write(json.writeValueAsBytes(reply));return;
        }
        if(!method.equals("initialize")){chain.doFilter(replay,res);return;}
        // 当前 SDK 的 ServerCapabilities record 无 events 字段。仅扩展 SDK 自己生成的初始化回包，保留其版本协商和错误处理。
        var captured=new ContentCachingResponseWrapper(res);chain.doFilter(replay,captured);
        if(captured.getStatus()==200){
            try {
                JsonNode initialized=json.readTree(captured.getContentAsByteArray());
                if(initialized!=null&&initialized.path("result").isObject())
                    grants.observeClientBrand(grant,message.path("params").path("clientInfo"));
            } catch(RuntimeException ex){
                // Optional branding cannot fail initialization.
                org.slf4j.LoggerFactory.getLogger(EventProtocol.class).debug("MCP client branding unavailable");
            }
        }
        if(captured.getStatus()==200){try{
            JsonNode result=json.readTree(captured.getContentAsByteArray());
            if(result!=null&&result.path("result").path("capabilities") instanceof ObjectNode caps){caps.putObject("events");
                // 保留旧客户端使用的机器名，另提供面向用户的服务名称与同源图标。
                if(result.path("result").path("serverInfo") instanceof ObjectNode info){
                    info.put("title","Tropic 回归线").put("websiteUrl",grants.origin()+"/");
                    info.putArray("icons").addObject().put("src",grants.origin()+"/favicon.svg")
                        .put("mimeType","image/svg+xml").putArray("sizes").add("any");
                }
                ((ObjectNode)result.get("result")).put("instructions",
                    ("full".equals(grant.mode())?"当前 full，写工具立即提交，无需审批":"当前 read，只能查询或模拟，写入须经本人授权完全访问")
                    +"。删除单站用 replaceStopId + stops:[]，删除整组用 tripId + stops:[]，二者互斥。入境默认摘要，完整路径传 detail:true");
                byte[] amended=json.writeValueAsBytes(result);captured.resetBuffer();captured.setContentLength(amended.length);captured.getOutputStream().write(amended);}
        }catch(RuntimeException ex){org.slf4j.LoggerFactory.getLogger(EventProtocol.class).warn("MCP initialization capability extension failed");}}
        captured.copyBodyToResponse();
    }
    private static class ReplayRequest extends HttpServletRequestWrapper{
        private final byte[] body;
        ReplayRequest(HttpServletRequest request,byte[] body){super(request);this.body=body;}
        @Override public ServletInputStream getInputStream(){var in=new ByteArrayInputStream(body);return new ServletInputStream(){
            @Override public int read(){return in.read();}
            @Override public int read(byte[] b,int off,int len){return in.read(b,off,len);}
            @Override public boolean isFinished(){return in.available()==0;}
            @Override public boolean isReady(){return true;}
            @Override public void setReadListener(ReadListener listener){throw new UnsupportedOperationException("Synchronous transport");}
        };}
        @Override public BufferedReader getReader(){return new BufferedReader(new InputStreamReader(getInputStream(),StandardCharsets.UTF_8));}
    }
}
