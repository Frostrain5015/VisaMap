package tech.frostrain.api.mcp;

import java.util.Map;
import org.springframework.context.annotation.*;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.ai.mcp.server.webmvc.transport.WebMvcStatelessServerTransport;
import io.modelcontextprotocol.json.jackson3.JacksonMcpJsonMapper;
import io.modelcontextprotocol.common.McpTransportContext;
import tech.frostrain.api.identity.AssistantGrants;
import tools.jackson.databind.json.JsonMapper;

/** MCP 请求不读取网页会话。通过传输上下文传递授权，避免异步执行时丢失或串用账号。 */
@Configuration
public class Transport {
    @Bean @Order(1)
    SecurityFilterChain mcpChain(HttpSecurity http,JsonMapper json,AssistantGrants grants,EventProtocol events) throws Exception {
        return http.securityMatcher("/mcp").sessionManagement(s->s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .csrf(c->c.disable()).requestCache(c->c.disable())
            .authorizeHttpRequests(a->a.anyRequest().permitAll())
            .addFilterBefore((request,response,chain)->{
                var req=(jakarta.servlet.http.HttpServletRequest)request;
                var res=(jakarta.servlet.http.HttpServletResponse)response;
                String origin=req.getHeader("Origin");
                if(origin!=null && !origin.equals(grants.origin())){ res.setStatus(403); return; }
                var grant=grants.resolve(req.getHeader("Authorization"));
                if(grant==null){
                    res.setHeader("WWW-Authenticate","Bearer resource_metadata=\""+grants.origin()+"/.well-known/oauth-protected-resource/mcp\"");
                    res.setStatus(401);
                    if(req.getHeader("Authorization")!=null){
                        res.setHeader("WWW-Authenticate",res.getHeader("WWW-Authenticate")+", error=\"invalid_token\"");
                        res.setContentType("application/json");
                        res.getOutputStream().write(json.writeValueAsBytes(ToolRegistry.permissionError(grants,false,false)));
                    }
                    return;
                }
                if(!"POST".equals(req.getMethod())){res.setStatus(405);res.setHeader("Allow","POST");return;}
                req.setAttribute("grant",grant);
                events.handle(req,res,chain,grant);
            },AuthorizationFilter.class).build();
    }

    @Bean
    WebMvcStatelessServerTransport tropicTransport(JsonMapper json) {
        return WebMvcStatelessServerTransport.builder().messageEndpoint("/mcp").maxRequestSize(65536)
            .jsonMapper(new JacksonMcpJsonMapper(json))
            .contextExtractor(req->McpTransportContext.create(Map.of("grant",req.attribute("grant").orElseThrow())))
            .build();
    }
}
