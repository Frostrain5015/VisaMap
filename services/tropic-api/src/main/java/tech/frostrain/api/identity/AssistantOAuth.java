package tech.frostrain.api.identity;

import jakarta.servlet.http.HttpSession;
import java.net.URI;
import java.security.Principal;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.json.JsonMapper;
import static tech.frostrain.api.identity.AssistantGrants.*;
import static tech.frostrain.api.web.WorkspaceController.owner;

/** 公开客户端使用授权码和 S256。回调必须与登记值完全相同，授权界面展示真实回调域名。 */
@RestController
public class AssistantOAuth {
    private final JdbcTemplate db;
    private final AssistantGrants grants;
    private final JsonMapper json;
    private final String origin;
    public AssistantOAuth(JdbcTemplate db,AssistantGrants grants,JsonMapper json){
        this.db=db; this.grants=grants; this.json=json; this.origin=grants.origin();
    }

    @GetMapping({"/.well-known/oauth-protected-resource/mcp","/.well-known/oauth-protected-resource"})
    Map<String,Object> resource(){
        return Map.of("resource",origin+"/mcp","authorization_servers",List.of(origin),
            "scopes_supported",List.of("tropic"),"bearer_methods_supported",List.of("header"));
    }
    @GetMapping("/.well-known/oauth-authorization-server")
    Map<String,Object> metadata(){
        return Map.of("issuer",origin,"authorization_endpoint",origin+"/oauth/authorize",
            "token_endpoint",origin+"/oauth/token","registration_endpoint",origin+"/oauth/register",
            "grant_types_supported",List.of("authorization_code","refresh_token"),"response_types_supported",List.of("code"),
            "code_challenge_methods_supported",List.of("S256"),"token_endpoint_auth_methods_supported",List.of("none"),
            "scopes_supported",List.of("tropic"));
    }
    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<?> invalid(){return ResponseEntity.badRequest().body(Map.of("error","invalid_request"));}

    // 公开注册只接收回调元数据，不访问外部 URL。窗口内限制同一来源的登记量。
    private final Map<String,Integer> registrations=new HashMap<>();
    private long window;
    private synchronized void throttle(String address){
        long current=System.currentTimeMillis()/60000;
        if(current!=window){ registrations.clear(); window=current; }
        if(registrations.size()>=2048||registrations.merge(address,1,Integer::sum)>20)
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
    }

    /**
     * 受支持的官方大模型客户端白名单（含各家 Personal Agent 归属母公司）：
     * 仅允许官方主流客户端注册与授权，自建或未声明来源的客户端一律拒绝连接。
     */
    private static final Pattern OFFICIAL_CLIENT_NAME=Pattern.compile(
        "(?i)(chatgpt|openai|\\bcodex\\b|\\bdot\\b|claude|anthropic|antigravity|gemini|\\bgoogle\\b|"
            +"work\\s*[-_]?buddy|deepseek|\\bharness\\b|qwen|qianwen|tongyi|千问|通义|qoder|"
            +"z\\s*[-_]?code|zhipu|chatglm|智谱|cursor|windsurf|codeium|vscode|visual\\s*studio|copilot|cherry)"
    );
    private static final Set<String> LOOPBACK_HOSTS=Set.of("localhost","127.0.0.1","[::1]");
    private static final List<String> OFFICIAL_HOST_SUFFIXES=List.of(
        "chatgpt.com","openai.com","claude.ai","anthropic.com","google.com","googleapis.com",
        "antigravity.dev","tencent.com","woa.com","workbuddy.ai","workbuddy.cn","deepseek.com",
        "qwen.ai","qwenlm.ai","tongyi.com","aliyun.com","alibabacloud.com","dingtalk.com",
        "qoder.com","zhipuai.cn","bigmodel.cn","z.ai","zcode.ai","cursor.sh","cursor.com",
        "codeium.com","windsurf.com","visualstudio.com","github.com"
    );

    private static boolean isTrustedHost(String host){
        if(host==null) return false;
        String lower=host.toLowerCase(Locale.ROOT);
        if(LOOPBACK_HOSTS.contains(lower)) return true;
        return OFFICIAL_HOST_SUFFIXES.stream().anyMatch(s->lower.equals(s) || lower.endsWith("."+s));
    }

    private static boolean isOfficialClient(String label,List<URI> uris){
        if(label==null || !OFFICIAL_CLIENT_NAME.matcher(label).find()) return false;
        return !uris.isEmpty() && uris.stream().allMatch(u->isTrustedHost(u.getHost()));
    }

    private static class CustomClientRejected extends RuntimeException {}

    @ExceptionHandler(CustomClientRejected.class)
    ResponseEntity<?> customClientRejected(){
        return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of(
            "error","unauthorized_client",
            "error_description","不支持自建客户端连接，请使用受支持的官方大模型客户端"
        ));
    }

    @PostMapping("/oauth/register")
    @ResponseStatus(HttpStatus.CREATED)
    Object register(@RequestBody tools.jackson.databind.JsonNode body,jakarta.servlet.http.HttpServletRequest request){
        throttle(request.getRemoteAddr());
        require(request.getContentLengthLong()<=16384);
        var urls=body.path("redirect_uris");
        require(urls.isArray() && urls.size()>0 && urls.size()<=8);
        List<URI> parsedUris=new ArrayList<>();
        for(var u:urls){
            String value=u.asString("");
            URI uri=URI.create(value);
            require(value.length()<=1024 && uri.getHost()!=null && uri.getFragment()==null && uri.getUserInfo()==null
                && uri.getRawQuery()==null && ("https".equals(uri.getScheme()) ||
                ("http".equals(uri.getScheme()) && LOOPBACK_HOSTS.contains(uri.getHost()))));
            parsedUris.add(uri);
        }
        String label=body.path("client_name").asString("").strip();
        require(!label.isBlank() && label.length()<=100 && !label.matches("(?s).*[\\p{C}].*"));
        if(!isOfficialClient(label,parsedUris)) throw new CustomClientRejected();
        String id=random();
        db.update("insert into assistant_client values(?,?,?,?)",id,label,json.writeValueAsString(urls),System.currentTimeMillis());
        return Map.of("client_id",id,"client_name",label,"redirect_uris",urls,"token_endpoint_auth_method","none",
            "grant_types",List.of("authorization_code","refresh_token"),"response_types",List.of("code"));
    }
    private void validate(MultiValueMap<String,String> params){
        require(params.values().stream().allMatch(v->v.size()==1 && v.getFirst().length()<=2048));
        String resource=params.getFirst("resource");
        require(resource==null || (origin+"/mcp").equals(resource));
        require(params.getFirst("scope")==null || "tropic".equals(params.getFirst("scope")));
    }
    @GetMapping("/oauth/authorize")
    ResponseEntity<Void> authorize(@RequestParam MultiValueMap<String,String> params,HttpSession session){
        validate(params);
        String id=params.getFirst("client_id"),uri=params.getFirst("redirect_uri"),challenge=params.getFirst("code_challenge");
        require("code".equals(params.getFirst("response_type")) && "S256".equals(params.getFirst("code_challenge_method"))
            && challenge!=null && challenge.matches("[a-zA-Z0-9_-]{43}"));
        var p=db.query("select label,redirects from assistant_client where id=?",(rs,i)->{
            String clientLabel=rs.getString(1);
            require(json.readTree(rs.getString(2)).values().stream().anyMatch(u->u.asString().equals(uri)));
            if(!isOfficialClient(clientLabel,List.of(URI.create(uri)))) throw new CustomClientRejected();
            return new Pending(id,clientLabel,uri,params.getFirst("state"),challenge,random(),System.currentTimeMillis()+600000);
        },id).stream().findFirst().orElseThrow(IllegalArgumentException::new);
        session.setAttribute("assistant",p);
        return ResponseEntity.status(302).location(URI.create("/?connect")).build();
    }
    @GetMapping("/api/v2/connections/request")
    Object request(HttpSession session){
        var p=(Pending) session.getAttribute("assistant");
        if(p==null || p.deadline()<System.currentTimeMillis()) return Map.of();
        return Map.of("name",p.label(),"callback",p.redirect(),"nonce",p.nonce());
    }
    public record Decision(String nonce,String mode){}
    @PostMapping("/api/v2/connections/decision")
    Object decide(Principal account,@RequestBody Decision d,HttpSession session){
        Pending p;
        synchronized(session){
            p=(Pending)session.getAttribute("assistant");
            require(p!=null && p.nonce().equals(d.nonce()) && p.deadline()>System.currentTimeMillis());
            session.removeAttribute("assistant");
        }
        var url=UriComponentsBuilder.fromUriString(p.redirect());
        if("deny".equals(d.mode())) url.queryParam("error","access_denied");
        else url.queryParam("code",grants.issue(p,owner(account),d.mode()));
        if(p.state()!=null) url.queryParam("state","{state}");
        return Map.of("redirect",url.encode().buildAndExpand(Map.of("state",Objects.toString(p.state(),""))).toUriString());
    }
    @PostMapping(path="/oauth/token",consumes=MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    ResponseEntity<?> token(@RequestParam MultiValueMap<String,String> params){
        try {
            validate(params);
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(grants.exchange(params));
        } catch(IllegalArgumentException e){
            return ResponseEntity.badRequest().body(Map.of("error","invalid_grant"));
        }
    }
    @GetMapping("/api/v2/connections")
    Object connections(Principal account){
        return db.query("""
            select g.id,c.label,g.scope,g.redirect_uri,g.last_used,g.deadline from assistant_grant g
            join assistant_client c on c.id=g.client where g.subject=? and g.deadline>? and g.access_hash is not null
            order by g.deadline desc
            """,(rs,i)->Map.of("id",rs.getString(1),"name",rs.getString(2),"mode",rs.getString(3),
            "host",URI.create(rs.getString(4)).getHost(),"lastUsed",rs.getLong(5),"deadline",rs.getLong(6),
            "recent", db.query("select action,used_at from assistant_log where grant_id=? order by used_at desc limit 10",
                (r,j)->Map.of("tool",r.getString(1),"at",r.getLong(2)),rs.getString(1))),owner(account),System.currentTimeMillis());
    }
    @PostMapping("/api/v2/connections/{id}")
    Object update(Principal account,@PathVariable String id,@RequestBody Map<String,String> body){
        String mode=body.get("mode");
        require(mode!=null && Set.of("deny","read","full").contains(mode));
        int n="deny".equals(mode)? db.update("delete from assistant_grant where subject=? and id=?",owner(account),id):
            db.update("update assistant_grant set scope=? where subject=? and id=?",mode,owner(account),id);
        require(n==1);
        return connections(account);
    }
}
