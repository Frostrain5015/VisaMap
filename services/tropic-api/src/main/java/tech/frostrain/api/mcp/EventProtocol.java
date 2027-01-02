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
    private final McpEvents events;private final AssistantGrants grants;private final JsonMapper json;
    public EventProtocol(McpEvents events,AssistantGrants grants,JsonMapper json){this.events=events;this.grants=grants;this.json=json;}
    public void handle(HttpServletRequest req,HttpServletResponse res,FilterChain chain,Grant grant)throws IOException,ServletException{
        byte[] body=req.getInputStream().readNBytes(65537);if(body.length>65536){res.setStatus(413);return;}
        var replay=new ReplayRequest(req,body);JsonNode message;
        try{message=json.readTree(body);}catch(RuntimeException bad){chain.doFilter(replay,res);return;}
        if(message==null||!message.isObject()){chain.doFilter(replay,res);return;}
        String method=message.path("method").asString("");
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
        if(captured.getStatus()==200){try{
            JsonNode result=json.readTree(captured.getContentAsByteArray());
            if(result!=null&&result.path("result").path("capabilities") instanceof ObjectNode caps){caps.putObject("events");byte[] amended=json.writeValueAsBytes(result);captured.resetBuffer();captured.setContentLength(amended.length);captured.getOutputStream().write(amended);}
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
