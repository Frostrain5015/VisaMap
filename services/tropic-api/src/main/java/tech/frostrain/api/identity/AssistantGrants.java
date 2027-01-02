package tech.frostrain.api.identity;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.MultiValueMap;

/** Frost ID 负责登录，回归线独立签发仅用于本服务的短期令牌，第三方不接触登录 Cookie。 */
@Service
public class AssistantGrants {
    public record Grant(String id,String owner,String mode,String requested) {
        public Grant(String id,String owner,String mode){this(id,owner,mode,"tropic");}
        public String scope(){return "tropic".equals(requested)?requested:"full".equals(mode)?"tropic:read tropic:write":"tropic:read";}
    }
    public record Pending(String client,String label,String redirect,String state,String challenge,String nonce,long deadline,String requested) {}
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
    private final JdbcTemplate db;
    private final String origin;
    public String origin(){return origin;}

    /** A connected MCP client can provide an icon after its OAuth grant is established.
     * Never replace a DCR-supplied logo or use this metadata to decide authorization.
     */
    public void observeClientBrand(Grant grant,tools.jackson.databind.JsonNode info){
        if(info==null||!info.isObject()) return;
        String logo=null;
        var icons=info.path("icons");
        if(icons.isArray()) for(int i=0;i<Math.min(icons.size(),8);i++){
            logo=ClientBrandAssets.runtimeIcon(icons.get(i).path("src").asString(""));
            if(logo!=null) break;
        }
        String site=ClientBrandAssets.metadata(info.path("websiteUrl").asString(""));
        if(logo==null&&site==null) return;
        String client=db.query("select client from assistant_grant where id=? and subject=? and deadline>? and access_hash is not null",
            (rs,i)->rs.getString(1),grant.id(),grant.owner(),System.currentTimeMillis()).stream().findFirst().orElse(null);
        if(client==null) return;
        String update="update assistant_client_brand set runtime_logo=coalesce(?,runtime_logo),runtime_site=coalesce(?,runtime_site) where client_id=?";
        if(db.update(update,logo,site,client)==0){
            try{db.update("insert into assistant_client_brand(client_id,runtime_logo,runtime_site) values(?,?,?)",client,logo,site);}
            catch(org.springframework.dao.DuplicateKeyException concurrent){db.update(update,logo,site,client);}
        }
    }


    public AssistantGrants(JdbcTemplate db,@Value("${frost.origin:http://127.0.0.1:${server.port}}") String origin) {
        this.db=db;
        this.origin=origin.replaceAll("/+$","");
    }
    public static String hash(String value) {
        try { return ENCODER.encodeToString(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch(NoSuchAlgorithmException e){ throw new IllegalStateException(e); }
    }
    static String random() {
        byte[] bytes=new byte[32];
        RANDOM.nextBytes(bytes);
        return ENCODER.encodeToString(bytes);
    }
    static void require(boolean condition) {
        if(!condition) throw new IllegalArgumentException();
    }
    public String issue(Pending p,String owner,String mode) {
        require(Set.of("read","full").contains(mode));
        require(!"tropic:read".equals(p.requested())||mode.equals("read"));
        String code=random();
        long now=System.currentTimeMillis();
        db.update("""
            insert into assistant_grant(id,subject,client,scope,redirect_uri,challenge,code_hash,expires,deadline,requested_scope)
            values(?,?,?,?,?,?,?,?,?,?)
            """,random(),owner,p.client(),mode,p.redirect(),p.challenge(),hash(code),now+90000,now+90000,p.requested());
        return code;
    }

    /** 单次兑换并轮换刷新令牌。过期、撤销或重复使用时，条件更新不会命中。 */
    @Transactional
    public Map<String,Object> exchange(MultiValueMap<String,String> params) {
        String client=params.getFirst("client_id"), type=params.getFirst("grant_type");
        String access=random(),refresh=random();
        long now=System.currentTimeMillis();
        int count;
        if("authorization_code".equals(type)){
            String verifier=params.getFirst("code_verifier");
            require(verifier!=null && verifier.matches("[a-zA-Z0-9._~-]{43,128}"));
            count=db.update("""
                update assistant_grant set access_hash=?,refresh_hash=?,expires=?,deadline=?,code_hash=null
                where code_hash=? and client=? and redirect_uri=? and challenge=? and deadline>?
                """,hash(access),hash(refresh),now+3600000,now+2592000000L,
                hash(Objects.toString(params.getFirst("code"),"")),client,params.getFirst("redirect_uri"),hash(verifier),now);
        } else {
            require("refresh_token".equals(type));
            count=db.update("""
                update assistant_grant set access_hash=?,refresh_hash=?,expires=?
                where refresh_hash=? and client=? and deadline>?
                """,hash(access),hash(refresh),now+3600000,hash(Objects.toString(params.getFirst("refresh_token"),"")),client,now);
        }
        require(count==1);
        var current=Objects.requireNonNull(resolve("Bearer "+access));
        // 即使客户端在兑换或刷新时重传 scope，也只能得到原有授权范围。
        if("refresh_token".equals(type)&&params.getFirst("scope")!=null){
            var allowed=Set.of(current.scope().split(" "));
            require(allowed.equals(new HashSet<>(Arrays.asList(params.getFirst("scope").split(" ")))));
        }
        return Map.of("access_token",access,"refresh_token",refresh,"token_type","Bearer","expires_in",3600,"scope",current.scope());
    }

    public Grant resolve(String header) {
        if(header==null || !header.matches("(?i)Bearer [a-zA-Z0-9_-]{43}")) return null;
        long now=System.currentTimeMillis();
        return db.query("select id,subject,scope,requested_scope from assistant_grant where access_hash=? and expires>? and deadline>?",
            (rs,i)->new Grant(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4)),hash(header.substring(7)),now,now)
            .stream().findFirst().orElse(null);
    }

    /** 每次工具调用重新检查权限，撤销连接或降为只读立即生效。审计只记工具名。 */
    @Transactional
    public boolean allow(Grant grant,String tool,boolean write) {
        long now=System.currentTimeMillis();
        int n=db.update("""
            update assistant_grant set last_used=? where id=? and subject=? and expires>? and deadline>?
            and scope=? and (scope='full' or ?=false)
            """,now,grant.id(),grant.owner(),now,now,grant.mode(),write);
        if(n==0) return false;
        db.update("insert into assistant_log values(?,?,?)",grant.id(),now,tool);
        return true;
    }
    public boolean isReadOnly(Grant grant){
        long now=System.currentTimeMillis();
        return Boolean.TRUE.equals(db.queryForObject("select count(*)>0 from assistant_grant where id=? and subject=? and scope='read' and expires>? and deadline>?",
            Boolean.class,grant.id(),grant.owner(),now,now));
    }
    @Scheduled(fixedDelay=3600000)
    void cleanup(){
        long now=System.currentTimeMillis();
        db.update("delete from assistant_grant where deadline<=?",now);
        db.update("delete from assistant_log where used_at<?",now-2592000000L);
        db.update("delete from trip_draft where created<?",now-604800000L);
        db.update("delete from assistant_client where created<? and not exists(select 1 from assistant_grant where client=assistant_client.id)",now-2592000000L);
    }
}
