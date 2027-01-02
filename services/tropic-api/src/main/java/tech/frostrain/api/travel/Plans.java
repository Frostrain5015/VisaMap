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
import tools.jackson.core.type.TypeReference;
import tech.frostrain.api.identity.AssistantGrants;
import tech.frostrain.api.identity.AssistantGrants.Grant;
import tech.frostrain.api.places.Guide;
import tech.frostrain.api.workspace.WorkspaceService;
import tech.frostrain.api.workspace.WorkspaceService.*;
import tools.jackson.databind.json.JsonMapper;

/** 授权后直接保存经过校验的行程变更，不向外部客户端暴露整份工作区的写入口。 */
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
            if(p.stops().isEmpty())groups.remove(old);
            else groups.set(groups.indexOf(old),new Journey(old.id(),name));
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
    private String fingerprint(Change change){return AssistantGrants.hash(json.writeValueAsString(change));}
    /** A consecutive retry of the same request at its resulting revision returns its original receipt. */
    public Optional<Map<String,Object>> receipt(Grant grant,Snapshot snap,Change change){
        return db.query("select response from assistant_trip_write where grant_id=? and revision=? and fingerprint=?",
            (r,i)->json.readValue(r.getString(1),new TypeReference<Map<String,Object>>(){}),
            grant.id(),snap.revision(),fingerprint(change)).stream().findFirst();
    }
    @Transactional
    public Map<String,Object> commit(Grant grant,Snapshot snap,Change change,Result result,Map<String,Object> out){
        long now=System.currentTimeMillis();
        // Recheck the live grant under a row lock to serialize with downgrade/revocation.
        var active=db.query("""
            select id from assistant_grant where id=? and subject=? and scope='full' and expires>? and deadline>? for update
            """,(r,i)->r.getString(1),grant.id(),grant.owner(),now,now);
        if(active.isEmpty())throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        // A parallel identical retry may already have committed while obtaining the lock.
        var current=workspaces.forPlanning(grant.owner());
        if(current.revision()!=snap.revision()){
            var prior=receipt(grant,current,change);
            if(prior.isPresent())return prior.get();
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        var updated=workspaces.save(grant.owner(),new Snapshot(snap.revision(),result.state()));
        out.put("status","applied");
        out.put("revision",updated.revision());
        db.update("delete from assistant_trip_write where grant_id=?",grant.id());
        db.update("insert into assistant_trip_write(grant_id,revision,fingerprint,response) values(?,?,?,?)",
            grant.id(),updated.revision(),fingerprint(change),json.writeValueAsString(out));
        return out;
    }
    /** Compatibility for older clients: manual review is retired; legacy drafts are never executed. */
    @GetMapping
    public List<Preview> drafts(Principal account){return List.of();}

    public Snapshot reminder(String owner,Snapshot snap,String stopId,int days){
        check(days>=0 && days<=90);
        var state=snap.state();
        var line=new ArrayList<>(state.line());
        var t=line.stream().filter(v->v.id().equals(stopId)&&v.recorded()==null).findFirst().orElseThrow(IllegalArgumentException::new);
        line.set(line.indexOf(t),new Stop(t.id(),t.code(),t.start(),t.end(),t.city(),t.en(),t.lng(),t.lat(),t.cityId(),t.poi(),
            t.entryId(),null,t.doc(),t.tripId(),days,t.spots()));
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
