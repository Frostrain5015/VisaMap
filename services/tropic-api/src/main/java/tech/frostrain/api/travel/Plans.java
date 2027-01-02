package tech.frostrain.api.travel;

import java.time.*;
import java.util.*;
import java.security.Principal;
import jakarta.validation.*;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.api.identity.AssistantGrants;
import tech.frostrain.api.identity.AssistantGrants.Grant;
import tech.frostrain.api.places.Guide;
import tech.frostrain.api.workspace.WorkspaceService;
import tech.frostrain.api.workspace.WorkspaceService.*;
import tools.jackson.databind.json.JsonMapper;
import static tech.frostrain.api.web.WorkspaceController.owner;

/** 只存储待确认的操作，不向外部客户端暴露整份工作区的写入口。 */
@RestController
@RequestMapping("/api/v2/drafts")
public class Plans {
    public record Visit(@Positive long cityId,@Size(max=200) String siteId,@NotNull LocalDate start,
                        @NotNull LocalDate end,Boolean sameEntry,@Size(max=80) String stopId) {}
    public record Proposal(@Size(max=120) String name,@Size(max=80) String tripId,@Size(max=80) String replaceStopId,
                           @NotNull @Size(max=50) List<@Valid @NotNull Visit> stops) {}
    public record Change(Proposal proposal,boolean history) {}
    public record Preview(String id,String name,boolean history,List<Stop> before,List<Stop> after,boolean stale){}
    public record Result(State state,Preview preview) {}
    private final Guide guide;
    private final WorkspaceService workspaces;
    private final JdbcTemplate db;
    private final JsonMapper json;
    private final Validator validator;
    public Plans(Guide guide,WorkspaceService workspaces,JdbcTemplate db,JsonMapper json,Validator validator){
        this.guide=guide;this.workspaces=workspaces;this.db=db;this.json=json;this.validator=validator;
    }
    private static void check(boolean condition){
        if(!condition) throw new IllegalArgumentException("请核对行程、日期与地点");
    }
    private static String uuid(){return UUID.randomUUID().toString();}
    public static List<Journey> journeys(State state){return Objects.requireNonNullElse(state.journeys(),List.of());}

    /** 替换时先从副本移除原计划，避免重复占用停留天数和入境次数。 */
    public Result apply(State state,Change change,String id){
        Proposal p=change.proposal();
        check(p!=null && validator.validate(p).isEmpty());
        boolean history=change.history(),group=p.tripId()!=null,single=p.replaceStopId()!=null;
        check(!(group&&single) && (!history || !group&&!single) && (!p.stops().isEmpty() || group || single));
        var line=new ArrayList<>(state.line());
        var trips=new ArrayList<>(state.trips());
        var groups=new ArrayList<>(journeys(state));
        var before=line.stream().filter(t->group&&p.tripId().equals(t.tripId())||single&&p.replaceStopId().equals(t.id())).toList();
        check(!(single&&before.isEmpty()) && before.stream().noneMatch(t->t.recorded()!=null));
        String tripId=group?p.tripId():single?before.getFirst().tripId():null;
        String name=p.name()==null?"":p.name().strip();
        if(group){
            Journey old=groups.stream().filter(g->g.id().equals(p.tripId())).findFirst().orElseThrow(IllegalArgumentException::new);
            if(name.isEmpty()) name=old.name();
            groups.set(groups.indexOf(old),new Journey(old.id(),name));
        } else if(!single && !history && !name.isEmpty()){
            tripId=uuid();
            groups.add(new Journey(tripId,name));
        }
        int index=before.isEmpty()?line.size():line.indexOf(before.getFirst());
        line.removeAll(before);
        var after=new ArrayList<Stop>();
        var today=LocalDate.now(ZoneId.of("Asia/Shanghai"));
        Set<String> seen=new HashSet<>();
        for(Visit visit:p.stops()){
            var city=guide.city(visit.cityId());
            var site=visit.siteId()==null?null:guide.sight(visit.siteId());
            check(site==null||city.sites().contains(site));
            check(!visit.start().isBefore(LocalDate.of(1900,1,1)) && !visit.end().isAfter(today.plusYears(20))
                && !visit.end().isBefore(visit.start()) && !visit.end().isAfter(visit.start().plusYears(2))
                && (history?!visit.end().isAfter(today):!visit.end().isBefore(today)));
            String key=visit.stopId();
            if(single && key==null && after.isEmpty()) key=p.replaceStopId();
            Stop old=null;
            if(key!=null){
                for(Stop t:before) if(key.equals(t.id())) old=t;
                check(old!=null && seen.add(key));
            } else key=uuid();
            String entry=key;
            if(Boolean.TRUE.equals(visit.sameEntry())){
                check(!after.isEmpty());
                Stop last=after.getLast();
                check(last.code().equals(city.code())&&!visit.start().isBefore(last.start())&&!visit.start().isAfter(last.end().plusDays(1)));
                entry=last.entryId();
            } else if(single && old!=null && old.code().equals(city.code())) entry=Objects.requireNonNullElse(old.entryId(),old.id());
            String doc="CN".equals(city.code())?"id-cn":Set.of("HK","MO").contains(city.code())&&state.query().ids().contains("permit")?"permit":"passport-cn";
            after.add(new Stop(key,city.code(),visit.start(),visit.end(),site==null?city.name():site.name(),city.en(),
                site==null?city.lng():site.lng(),site==null?city.lat():site.lat(),city.cityId(),site==null?null:site.index(),
                entry,null,history?doc:null,tripId,old==null?Integer.valueOf(0):old.reminderDays()));
        }
        if(history) trips.addAll(after); else line.addAll(index,after);
        var next=WorkspaceService.plan(state,line,trips,groups,state.favs());
        check(validator.validate(next).isEmpty());
        return new Result(next,new Preview(id,name,history,before,after,false));
    }
    public String propose(Grant grant,Snapshot snap,Change change){
        String body=json.writeValueAsString(change);
        String fingerprint=AssistantGrants.hash(grant.id()+"|"+snap.revision()+"|"+body);
        var previous=db.query("select id from trip_draft where fingerprint=?",(r,i)->r.getString(1),fingerprint);
        if(!previous.isEmpty())return previous.getFirst();
        check(db.queryForObject("select count(*) from trip_draft where subject=?",Integer.class,grant.owner())<30);
        String id=uuid();
        db.update("insert into trip_draft values(?,?,?,?,?,?,?)",id,grant.owner(),grant.id(),snap.revision(),body,System.currentTimeMillis(),fingerprint);
        return id;
    }
    @GetMapping
    public List<Preview> drafts(Principal account){
        var snap=workspaces.forPlanning(owner(account));
        return db.query("select id,revision,body from trip_draft where subject=? order by created desc",(r,i)->{
            String id=r.getString(1);
            var change=json.readValue(r.getString(3),Change.class);
            if(snap.revision()==r.getLong(2)){
                try{return apply(snap.state(),change,id).preview();}catch(IllegalArgumentException invalid){ /* 目录或日期已变化 */ }
            }
            return new Preview(id,change.proposal().name(),change.history(),List.of(),List.of(),true);
        },owner(account));
    }

    /** 审批与版本校验在同一事务中。其他设备更新过行程时要求助手重新推演。 */
    @PostMapping("/{id}/{action}") @Transactional
    public Object decide(Principal account,@PathVariable String id,@PathVariable String action){
        String subject=owner(account);
        if("approve".equals(action)){
            var snap=workspaces.forPlanning(subject);
            var change=db.query("""
                select d.body from trip_draft d join assistant_grant g on d.grant_id=g.id
                where d.id=? and d.subject=? and d.revision=? and g.scope='full' and g.deadline>? for update
                """,(r,i)->json.readValue(r.getString(1),Change.class),id,subject,snap.revision(),System.currentTimeMillis())
                .stream().findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.CONFLICT));
            workspaces.save(subject,new Snapshot(snap.revision(),apply(snap.state(),change,id).state()));
        } else if(!"reject".equals(action)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        db.update("delete from trip_draft where subject=? and id=?",subject,id);
        return Map.of("ok",true);
    }
    public Snapshot reminder(String owner,Snapshot snap,String stopId,int days){
        check(days>=0 && days<=90);
        var state=snap.state();
        var line=new ArrayList<>(state.line());
        var t=line.stream().filter(v->v.id().equals(stopId)&&v.recorded()==null).findFirst().orElseThrow(IllegalArgumentException::new);
        line.set(line.indexOf(t),new Stop(t.id(),t.code(),t.start(),t.end(),t.city(),t.en(),t.lng(),t.lat(),t.cityId(),t.poi(),
            t.entryId(),null,t.doc(),t.tripId(),days));
        return workspaces.save(owner,new Snapshot(snap.revision(),WorkspaceService.plan(state,line,state.trips(),state.journeys(),state.favs())));
    }
    public List<String> completed(String owner,String stop){
        return db.query("select title from trip_task where subject=? and stop_id=?",(r,i)->r.getString(1),owner,stop);
    }
    @Transactional
    public Object task(String owner,State state,String stop,String title,boolean complete){
        check(state.line().stream().anyMatch(s->s.id().equals(stop)) && !title.isBlank() && title.length()<=120);
        db.update("delete from trip_task where subject=? and stop_id=? and title=?",owner,stop,title);
        if(complete) db.update("insert into trip_task values(?,?,?)",owner,stop,title);
        return completed(owner,stop);
    }
}
