package tech.frostrain.api.identity;

import jakarta.servlet.http.HttpSession;
import java.net.URI;
import java.security.Principal;
import java.util.*;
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
    private final ClientBrandAssets brandAssets=new ClientBrandAssets();
    public AssistantOAuth(JdbcTemplate db,AssistantGrants grants,JsonMapper json){
        this.db=db; this.grants=grants; this.json=json; this.origin=grants.origin();
    }

    @GetMapping({"/.well-known/oauth-protected-resource/mcp","/.well-known/oauth-protected-resource"})
    Map<String,Object> resource(){
        return Map.of("resource_name","Tropic 回归线","resource",origin+"/mcp","authorization_servers",List.of(origin),
            "scopes_supported",List.of("tropic","tropic:read","tropic:write"),"bearer_methods_supported",List.of("header"));
    }
    @GetMapping("/.well-known/oauth-authorization-server")
    Map<String,Object> metadata(){
        return Map.of("issuer",origin,"authorization_endpoint",origin+"/oauth/authorize",
            "token_endpoint",origin+"/oauth/token","registration_endpoint",origin+"/oauth/register",
            "grant_types_supported",List.of("authorization_code","refresh_token"),"response_types_supported",List.of("code"),
            "code_challenge_methods_supported",List.of("S256"),"token_endpoint_auth_methods_supported",List.of("none"),
            "scopes_supported",List.of("tropic","tropic:read","tropic:write"));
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

    private static final Set<String> LOOPBACK_HOSTS=Set.of("localhost","127.0.0.1","[::1]");

    private static class InvalidRedirectRejected extends RuntimeException {}

    @ExceptionHandler(InvalidRedirectRejected.class)
    ResponseEntity<?> invalidRedirectRejected(){
        return ResponseEntity.badRequest().body(Map.of(
            "error","invalid_redirect_uri",
            "error_description","Unsupported redirect_uri. Use an HTTPS callback or an HTTP loopback callback."
        ));
    }

    static URI registrationRedirect(String value){
        try {
            URI uri=URI.create(value);
            if(value.length()>1024 || uri.getHost()==null || uri.getFragment()!=null ||
                uri.getUserInfo()!=null || uri.getRawQuery()!=null ||
                (uri.getPort()!=-1 && (uri.getPort()<1 || uri.getPort()>65535)) ||
                !("https".equals(uri.getScheme()) ||
                    ("http".equals(uri.getScheme()) && LOOPBACK_HOSTS.contains(uri.getHost()))))
                throw new InvalidRedirectRejected();
            return uri;
        } catch(IllegalArgumentException e){
            throw new InvalidRedirectRejected();
        }
    }

    // RFC 8252 permits an ephemeral port for native loopback redirects, but
    // nothing else may change. The actual URI is still bound to the auth code.
    static boolean matchesRegisteredRedirect(String registered,String requested){
        if(requested==null) return false;
        try {
            URI a=registrationRedirect(registered),b=registrationRedirect(requested);
            if(registered.equals(requested)) return true;
            return "http".equals(a.getScheme()) && "http".equals(b.getScheme()) &&
                LOOPBACK_HOSTS.contains(a.getHost()) && a.getHost().equals(b.getHost()) &&
                Objects.equals(a.getRawPath(),b.getRawPath()) && b.getPort()>0;
        } catch(InvalidRedirectRejected e){
            return false;
        }
    }

    @PostMapping("/oauth/register")
    @ResponseStatus(HttpStatus.CREATED)
    @org.springframework.transaction.annotation.Transactional
    Object register(@RequestBody tools.jackson.databind.JsonNode body,jakarta.servlet.http.HttpServletRequest request){
        throttle(request.getRemoteAddr());
        require(request.getContentLengthLong()<=16384);
        var urls=body.path("redirect_uris");
        require(urls.isArray() && urls.size()>0 && urls.size()<=8);
        for(var u:urls){
            registrationRedirect(u.asString(""));
        }
        String label=body.path("client_name").asString("").strip();
        require(!label.isBlank() && label.length()<=100 && !label.matches("(?s).*[\\p{C}].*"));
        String id=random();
        db.update("insert into assistant_client values(?,?,?,?)",id,label,json.writeValueAsString(urls),System.currentTimeMillis());
        // RFC 7591 metadata is optional. No network request or trust decision occurs during registration.
        String logo=ClientBrandAssets.metadata(body.path("logo_uri").asString(""));
        String site=ClientBrandAssets.metadata(body.path("client_uri").asString(""));
        if(logo!=null||site!=null)
            db.update("insert into assistant_client_brand(client_id,logo_uri,client_uri) values(?,?,?)",id,logo,site);
        Map<String,Object> reply=new LinkedHashMap<>(Map.of("client_id",id,"client_name",label,
            "redirect_uris",urls,"token_endpoint_auth_method","none",
            "grant_types",List.of("authorization_code","refresh_token"),"response_types",List.of("code")));
        if(logo!=null) reply.put("logo_uri",logo);
        if(site!=null) reply.put("client_uri",site);
        return reply;
    }
    private void validate(MultiValueMap<String,String> params){
        require(params.values().stream().allMatch(v->v.size()==1 && v.getFirst().length()<=2048));
        String resource=params.getFirst("resource");
        require(resource==null || (origin+"/mcp").equals(resource));
        requested(params.getFirst("scope"));
    }
    private static String requested(String scope){
        if(scope==null||scope.equals("tropic"))return "tropic";
        var scopes=new HashSet<>(Arrays.asList(scope.split(" ")));
        require(Set.of("tropic","tropic:read","tropic:write").containsAll(scopes));
        return scopes.contains("tropic:write")?"tropic:read tropic:write":"tropic:read";
    }
    @GetMapping("/oauth/authorize")
    ResponseEntity<Void> authorize(@RequestParam MultiValueMap<String,String> params,HttpSession session){
        validate(params);
        String id=params.getFirst("client_id"),uri=params.getFirst("redirect_uri"),challenge=params.getFirst("code_challenge");
        require("code".equals(params.getFirst("response_type")) && "S256".equals(params.getFirst("code_challenge_method"))
            && challenge!=null && challenge.matches("[a-zA-Z0-9_-]{43}"));
        var p=db.query("select label,redirects from assistant_client where id=?",(rs,i)->{
            String clientLabel=rs.getString(1);
            require(json.readTree(rs.getString(2)).values().stream().anyMatch(u->matchesRegisteredRedirect(u.asString(),uri)));
            return new Pending(id,clientLabel,uri,params.getFirst("state"),challenge,random(),System.currentTimeMillis()+600000,requested(params.getFirst("scope")));
        },id).stream().findFirst().orElseThrow(IllegalArgumentException::new);
        session.setAttribute("assistant",p);
        return ResponseEntity.status(302).location(URI.create("/?connect")).build();
    }
    @GetMapping("/api/v2/connections/request")
    Object request(HttpSession session){
        var p=(Pending) session.getAttribute("assistant");
        if(p==null || p.deadline()<System.currentTimeMillis()) return Map.of();
        BrandSource brand=brand(p.client());
        return Map.of("readOnly","tropic:read".equals(p.requested()),"name",p.label(),"callback",p.redirect(),"nonce",p.nonce(),
            "icon",iconPath(p.client(),p.label(),brand.logo(),brand.site(),p.redirect()));
    }
    private record BrandSource(String label,String logo,String site) {}
    private BrandSource brand(String id){
        return db.query("select c.label,coalesce(logo_uri,runtime_logo),coalesce(client_uri,runtime_site) from assistant_client c left join assistant_client_brand b on b.client_id=c.id where c.id=?",
            (rs,i)->new BrandSource(rs.getString(1),rs.getString(2),rs.getString(3)),id)
            .stream().findFirst().orElse(new BrandSource("",null,null));
    }
    private static String iconPath(String id,String label,String logo,String site,String callback){
        return AgentLogos.match(label).isPresent() || ClientBrandAssets.hasCandidate(logo,site,callback)?"/api/v2/connections/icon/"+id:"";
    }
    @GetMapping("/api/v2/connections/icon/{id}")
    ResponseEntity<byte[]> icon(Principal account,HttpSession session,@PathVariable String id){
        // Only a pending consent or an active grant owned by this account can initiate an icon fetch.
        if(account==null||!id.matches("[A-Za-z0-9_-]{1,64}")) return ResponseEntity.notFound().build();
        var p=(Pending)session.getAttribute("assistant");
        String callback=p!=null&&p.deadline()>System.currentTimeMillis()&&id.equals(p.client())?p.redirect():null;
        if(callback==null) callback=db.query("""
            select redirect_uri from assistant_grant where subject=? and client=? and deadline>? and access_hash is not null
            order by deadline desc limit 1
            """,(rs,i)->rs.getString(1),owner(account),id,System.currentTimeMillis()).stream().findFirst().orElse(null);
        if(callback==null) return ResponseEntity.notFound().build();
        BrandSource brand=brand(id);
        var local=AgentLogos.resolve(brand.label());
        var image=local.isPresent()?local:brandAssets.resolve(brand.logo(),brand.site(),callback);
        if(image.isEmpty()) return ResponseEntity.notFound().cacheControl(CacheControl.noStore()).build();
        var asset=image.get();
        // SVGs are loaded only as images. This CSP also protects direct navigation.
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(asset.type()))
            .cacheControl(local.isPresent()?CacheControl.maxAge(java.time.Duration.ofDays(1)).cachePrivate():CacheControl.noStore())
            .header("Content-Security-Policy","sandbox; default-src 'none'; style-src 'unsafe-inline'")
            .header("X-Content-Type-Options","nosniff")
            .header("Cross-Origin-Resource-Policy","same-origin")
            .body(asset.bytes());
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
            select g.id,c.label,g.scope,g.redirect_uri,g.last_used,g.deadline,c.id,coalesce(b.logo_uri,b.runtime_logo),coalesce(b.client_uri,b.runtime_site),g.requested_scope from assistant_grant g
            join assistant_client c on c.id=g.client left join assistant_client_brand b on b.client_id=c.id where g.subject=? and g.deadline>? and g.access_hash is not null
            order by g.deadline desc
            """,(rs,i)->Map.of("readOnly","tropic:read".equals(rs.getString(10)),"id",rs.getString(1),"name",rs.getString(2),"mode",rs.getString(3),
            "host",URI.create(rs.getString(4)).getHost(),"lastUsed",rs.getLong(5),"deadline",rs.getLong(6),
            "icon",iconPath(rs.getString(7),rs.getString(2),rs.getString(8),rs.getString(9),rs.getString(4)),
            "recent", db.query("select action,used_at from assistant_log where grant_id=? order by used_at desc limit 10",
                (r,j)->Map.of("tool",r.getString(1),"at",r.getLong(2)),rs.getString(1))),owner(account),System.currentTimeMillis());
    }
    @PostMapping("/api/v2/connections/{id}")
    Object update(Principal account,@PathVariable String id,@RequestBody Map<String,String> body){
        String mode=body.get("mode");
        require(mode!=null && Set.of("deny","read","full").contains(mode));
        int n="deny".equals(mode)? db.update("delete from assistant_grant where subject=? and id=?",owner(account),id):
            db.update("update assistant_grant set scope=? where subject=? and id=? and (requested_scope<>'tropic:read' or ?='read')",mode,owner(account),id,mode);
        require(n==1);
        return connections(account);
    }
}
