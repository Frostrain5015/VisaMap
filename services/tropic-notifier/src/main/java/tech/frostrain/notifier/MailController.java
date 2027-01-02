package tech.frostrain.notifier;

import java.nio.charset.StandardCharsets;
import jakarta.mail.internet.InternetAddress;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.javamail.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.contracts.Messages.*;

/** 仅接受内部网关的投递任务。显式使用加密 SMTP，未配置时返回不可用。 */
@RestController
@RequestMapping("/internal/v1/mail")
public class MailController {
    private final JdbcTemplate db;
    private final JavaMailSenderImpl sender;
    private final String from;

    public MailController(JdbcTemplate db,@Value("${TROPIC_SMTP_HOST:}") String host,
            @Value("${TROPIC_SMTP_PORT:465}") int port,@Value("${TROPIC_SMTP_USER:}") String user,
            @Value("${TROPIC_SMTP_PASSWORD:}") String password,@Value("${TROPIC_SMTP_FROM:}") String from){
        this.db=db;
        this.from=from.isBlank()?user:from;
        if(host.isBlank()||user.isBlank()||password.isBlank()) { sender=null;return; }
        sender=new JavaMailSenderImpl();
        sender.setHost(host); sender.setPort(port); sender.setUsername(user); sender.setPassword(password);
        var props=sender.getJavaMailProperties();
        props.setProperty("mail.smtp.auth","true");
        props.setProperty("mail.smtp.ssl.checkserveridentity","true");
        props.setProperty("mail.smtp.ssl.enable",String.valueOf(port==465));
        props.setProperty("mail.smtp.starttls.enable",String.valueOf(port!=465));
        props.setProperty("mail.smtp.starttls.required",String.valueOf(port!=465));
        for(String k:new String[]{"connectiontimeout","timeout","writetimeout"}) props.setProperty("mail.smtp."+k,"4000");
    }

    @GetMapping MailStatus ready(){return new MailStatus(sender!=null);}
    @PostMapping void deliver(@RequestBody Mail mail) {
        if(sender==null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        if(!mail.key().matches("[A-Za-z0-9_-]{43}") || mail.subject().matches("(?s).*[\\r\\n].*"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        long now=System.currentTimeMillis();
        try {
            db.update("insert into mail_receipt values(?,false,?,1)",mail.key(),now+120000);
        } catch(DuplicateKeyException exists){
            if(Boolean.TRUE.equals(db.queryForObject("select sent from mail_receipt where event_key=?",Boolean.class,mail.key()))) return;
            if(db.update("update mail_receipt set attempts=attempts+1,retry_at=? where event_key=? and sent=false and retry_at<=?",
                    now+120000,mail.key(),now)!=1) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        try {
            var message=sender.createMimeMessage();
            var helper=new MimeMessageHelper(message,false,StandardCharsets.UTF_8.name());
            helper.setValidateAddresses(true);
            helper.setFrom(new InternetAddress(from,"回归线","UTF-8"));
            helper.setTo(new InternetAddress(mail.address(),true));
            helper.setSubject(mail.subject());
            helper.setText(mail.content(),false);
            sender.send(message);
        } catch(Exception failed){
            db.update("update mail_receipt set retry_at=? where event_key=?",now+900000,mail.key());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        db.update("update mail_receipt set sent=true where event_key=?",mail.key());
    }
}
