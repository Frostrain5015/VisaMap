package tech.frostrain.api.notification;

import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.client.RestClientException;
import tech.frostrain.api.briefing.TripReport;
import tech.frostrain.api.eligibility.Assessments;
import tech.frostrain.api.gateway.WorkerClients.Notifications;
import tech.frostrain.api.identity.AssistantGrants;
import tech.frostrain.api.workspace.WorkspaceService;
import tech.frostrain.contracts.Messages.Mail;
import tools.jackson.databind.json.JsonMapper;

/** 按用户所在时区从最新档案计算待发事件。改期、删站、关闭渠道后不再按旧计划投递。 */
@Service
public class MailSchedule {
    private record Account(String subject,String email,ZoneId zone,int days,boolean changes,String digest,long checked){}
    private final JdbcTemplate db;
    private final WorkspaceService workspaces;
    private final Notifications worker;
    private final Assessments assessments;
    private final TripReport reports;
    private final JsonMapper json;
    private final String origin;
    public MailSchedule(JdbcTemplate db,WorkspaceService workspaces,Notifications worker,Assessments assessments,
                        TripReport reports,JsonMapper json,AssistantGrants grants){
        this.db=db;this.workspaces=workspaces;this.worker=worker;this.assessments=assessments;this.reports=reports;
        this.json=json;this.origin=grants.origin();
    }
    @Scheduled(fixedDelayString="${notification.mail-ms:300000}",initialDelay=15000)
    void run(){
        var accounts=db.query("select * from mail_preference",(r,i)->new Account(r.getString("subject"),r.getString("address"),
            ZoneId.of(r.getString("zone")),r.getInt("expiry_days"),r.getBoolean("changes"),r.getString("last_digest"),r.getLong("checked")));
        if(accounts.isEmpty())return;
        try{if(!worker.mailReady())return;}catch(RestClientException ex){return;}
        for(var a:accounts){
            try{check(a,ZonedDateTime.now(a.zone()));}
            catch(RuntimeException failure){
                org.slf4j.LoggerFactory.getLogger(MailSchedule.class).warn("提醒检查未完成，将自动重试 ({})",failure.getClass().getSimpleName());
            }
        }
    }
    public static boolean due(LocalDate today,LocalDate date,Integer days){
        return days!=null && days>0 && !date.isBefore(today) && ChronoUnit.DAYS.between(today,date)<=days;
    }
    private void check(Account a,ZonedDateTime now){
        if(now.getHour()<8 || now.getHour()>=22)return;
        var today=now.toLocalDate();
        var snap=workspaces.load(a.subject);
        var s=snap.state();
        if(s==null)return;
        for(var t:s.line()) if(t.recorded()==null&&due(today,t.start(),t.reminderDays()))
            send(a,snap.revision(),"trip:"+t.id()+":"+t.start(),"出发提醒",t.start()+" 前往"+t.city()+"，请核对行前清单");
        if(s.visas()!=null)for(var visa:s.visas())if(due(today,visa.validUntil(),a.days))
            send(a,snap.revision(),"visa:"+visa.id()+":"+visa.validUntil(),"签证到期提醒",
                Objects.requireNonNullElse(visa.label(),visa.typeId())+" 将于 "+visa.validUntil()+" 到期");
        if(s.query().expires()!=null)for(var d:s.query().expires().entrySet()) if(due(today,d.getValue(),a.days))
            send(a,snap.revision(),"doc:"+d.getKey()+":"+d.getValue(),"证件到期提醒",
                Map.of("id-cn","居民身份证","permit","港澳通行证","passport-cn","中国护照").getOrDefault(d.getKey(),"旅行证件")+" 将于 "+d.getValue()+" 到期");
        if(!a.changes||System.currentTimeMillis()-a.checked<21600000)return;
        var stops=s.line().stream().filter(t->t.recorded()==null&&!t.end().isBefore(today)&&!t.start().isAfter(today.plusDays(30)))
            .sorted(Comparator.comparing(t->t.start())).toList();
        var result=assessments.assistant(a.subject,snap.revision(),s,"tourism");
        var old=json.readTree(a.digest==null?"{}":a.digest);
        var digest=new TreeMap<String,String>();
        var changed=new LinkedHashSet<String>();
        for(int i=0;i<stops.size();i+=20){
            var batch=stops.subList(i,Math.min(stops.size(),i+20));
            var rows=reports.report(a.subject,snap,batch,result,true);
            for(int j=0;j<batch.size();j++){
                var stop=batch.get(j);
                var row=rows.get(j);
                String previous=old.path(stop.id()).asString("");
                if(row.get("weather") instanceof Map<?,?> w && "unavailable".equals(w.get("coverage"))){
                    if(!previous.isEmpty()) digest.put(stop.id(),previous);
                    continue;
                }
                String value=row.get("fingerprint").toString();
                digest.put(stop.id(),value);
                if(!previous.isEmpty()&&!previous.equals(value)) changed.add(stop.city());
            }
        }
        String next=json.writeValueAsString(digest);
        if(!changed.isEmpty())send(a,snap.revision(),"changes:"+a.checked+":"+next,"行前清单有更新",
            String.join("、",changed)+"的入境、天气或准备事项有变化，请查看行前清单");
        db.update("update mail_preference set checked=?,last_digest=? where subject=? and checked=?",
            System.currentTimeMillis(),next,a.subject,a.checked);
    }
    private void send(Account a,long revision,String event,String title,String text){
        String key=AssistantGrants.hash(a.subject+"|"+event);
        if(!Boolean.TRUE.equals(db.queryForObject("""
            select exists(select 1 from workspace w join mail_preference m on w.subject=m.subject
            where w.subject=? and w.revision=? and m.address=? and not exists(select 1 from mail_sent where event_key=?))
            """,Boolean.class,a.subject,revision,a.email,key)))return;
        worker.send(new Mail(key,a.email,"回归线｜"+title,text+"\n\n打开回归线 "+origin+"/\n管理邮件提醒 "+origin+"/?settings"));
        db.update("insert into mail_sent values(?,?)",key,System.currentTimeMillis());
    }
}
