package tech.frostrain.api.notification;

import java.security.Principal;
import java.time.*;
import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.api.gateway.WorkerClients.Notifications;
import static tech.frostrain.api.web.WorkspaceController.owner;

/** 仅网页会话可开启邮件渠道，地址只取自经 Frost ID 验证的声明。 */
@RestController
@RequestMapping("/api/v2/mail")
public class MailSettings {
    public record Preference(boolean enabled,@NotBlank String zone,@Min(0) @Max(180) int expiryDays,boolean changes){}
    private final JdbcTemplate db;
    private final Notifications worker;
    public MailSettings(JdbcTemplate db,Notifications worker){this.db=db;this.worker=worker;}
    private String address(Principal account){
        if(account instanceof OAuth2AuthenticationToken token && token.getPrincipal() instanceof OidcUser user &&
            Boolean.TRUE.equals(user.getEmailVerified()) && user.getEmail()!=null &&
            user.getEmail().matches("[^@,;\\s<>]+@[^@,;\\s<>]+")) return user.getEmail();
        return "";
    }
    public Preference preference(String subject){
        return db.query("select * from mail_preference where subject=?",(r,i)->new Preference(true,r.getString("zone"),
            r.getInt("expiry_days"),r.getBoolean("changes")),subject).stream().findFirst()
            .orElse(new Preference(false,"Asia/Shanghai",30,false));
    }
    public void subscribe(String subject,boolean enabled){
        if(db.update("update mail_preference set changes=?,last_digest=null,checked=0 where subject=? and changes<>?",
            enabled,subject,enabled)==0 && !preference(subject).enabled()) throw new IllegalArgumentException("请先在个人中心启用邮件提醒");
    }
    @GetMapping public Map<String,Object> read(Principal account){
        String email=address(account);
        boolean ready;
        try {ready=worker.mailReady();} catch(RestClientException ex){ready=false;}
        return Map.of("ready",ready,"verified",!email.isEmpty(),"preference",preference(owner(account)));
    }
    @PostMapping @Transactional
    public Map<String,Object> save(Principal account,@Valid @RequestBody Preference p){
        String subject=owner(account),email=address(account);
        if(p.enabled() && (email.isEmpty() || !ZoneId.getAvailableZoneIds().contains(p.zone())))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if(p.enabled() && !worker.mailReady()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        db.update("delete from mail_preference where subject=?",subject);
        if(p.enabled()) db.update("insert into mail_preference(subject,address,zone,expiry_days,changes) values(?,?,?,?,?)",
            subject,email,p.zone(),p.expiryDays(),p.changes());
        return read(account);
    }
}
