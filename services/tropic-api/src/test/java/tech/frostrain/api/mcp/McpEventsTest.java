package tech.frostrain.api.mcp;

import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.mock.web.*;
import org.springframework.transaction.support.TransactionTemplate;
import tech.frostrain.api.briefing.TripReport;
import tech.frostrain.api.eligibility.Assessments;
import tech.frostrain.api.identity.AssistantGrants;
import tech.frostrain.api.identity.AssistantGrants.Grant;
import tech.frostrain.api.travel.Stop;
import tech.frostrain.api.workspace.WorkspaceService;
import tech.frostrain.api.workspace.WorkspaceService.*;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class McpEventsTest {
    private final JsonMapper json=JsonMapper.builder().build();
    private JdbcTemplate db;private FakeWebhook webhook;private McpEvents service;private Grant grant;private LocalDate today;private long scheduled;private Stop stop;private String severity="pass";
    private static final String SECRET="whsec_"+Base64.getEncoder().encodeToString(new byte[32]);
    private static final String URL="https://example.com/mcp/callback";
    @BeforeEach void setup(){
        var ds=new DriverManagerDataSource("jdbc:h2:mem:event"+UUID.randomUUID()+";MODE=PostgreSQL;DB_CLOSE_DELAY=-1","sa","");
        db=new JdbcTemplate(ds);new ResourceDatabasePopulator(new ClassPathResource("db/migration/V3__assistants.sql"),new ClassPathResource("db/migration/V4__mcp_events.sql")).execute(ds);
        long now=System.currentTimeMillis();db.update("insert into assistant_client values(?,?,?,?)","client","Test","[]",now);
        db.update("insert into assistant_grant(id,subject,client,scope,redirect_uri,challenge,expires,deadline) values(?,?,?,?,?,?,?,?)","grant","person","client","read","https://example.com","test",now+3600000,now+86400000);
        grant=new Grant("grant","person","read");
        webhook=new FakeWebhook(json);

    }

    private static class FakeWebhook extends EventWebhook {
        boolean verified=true;int status=200;final List<String> delivered=new ArrayList<>();
        FakeWebhook(JsonMapper json){super(json,"test storage key");}
        @Override boolean verify(String url,String secret,String id){return verified;}
        @Override Response post(String url,String secret,String subscription,String id,byte[] body){delivered.add(id);return new Response(status,new byte[0]);}
    }
    private void prepare(int lead){
        McpEvents.AssessmentSource assessments=(owner,revision,state)->null;
        today=LocalDate.now(ZoneId.of("Asia/Shanghai"));scheduled=today.atTime(10,0).atZone(ZoneId.of("Asia/Shanghai")).toInstant().toEpochMilli();
        stop=new Stop("stop1","SG",today.plusDays(lead),today.plusDays(lead+3),"Singapore","Singapore",0,0,1880252L,null,null,null,null,"trip1",0);
        State state=new State(null,List.of(),List.of(),List.of(stop),List.of(),List.of(),false,List.of(),List.of(),null);var snap=new Snapshot(1,state);
        var workspace=new WorkspaceService(null,null,null,null){@Override public Snapshot load(String owner){assertEquals("person",owner);return snap;}};
        var reports=new TripReport(null,null,null,null,json){@Override public List<Map<String,Object>> report(String owner,Snapshot selected,List<Stop> stops,Assessments.Response result,boolean compact){
            var row=new LinkedHashMap<String,Object>();row.put("stop",stop);row.put("entry",Map.of("status",severity.equals("red")?"required_action":"eligible"));
            row.put("weather",Map.of("coverage","full","severe",List.of(),"rain",List.of()));row.put("completedPersonalTasks",List.of());return List.of(row);}};
        service=new McpEvents(db,new TransactionTemplate(new DataSourceTransactionManager(db.getDataSource())),json,webhook,workspace,assessments,reports);
    }
    private tools.jackson.databind.JsonNode params(String event,List<Integer> lead,String priority,String url){
        var filters=new LinkedHashMap<String,Object>();filters.put("tripId","trip1");filters.put("minimumPriority",priority);if(lead!=null)filters.put("leadDays",lead);
        return json.valueToTree(Map.of("name",event,"arguments",filters,"delivery",Map.of("mode","webhook","url",url,"secret",SECRET)));
    }
    @Test void changeAndTimeSeparateAndDeduplicate(){
        prepare(3);var a=params(McpEvents.CHANGE,null,"red",URL);var b=params(McpEvents.DEPARTURE,List.of(7,3,1),"red",URL);
        assertNotNull(service.subscribe(grant,a));assertNotNull(service.subscribe(grant,b));service.scanAt(scheduled);
        assertEquals(0,db.queryForObject("select count(*) from mcp_event_delivery",Integer.class)); // baseline only; no unresolved risks
        severity="red";service.scanAt(scheduled+1000);
        assertEquals(1,db.queryForObject("select count(*) from mcp_event_delivery",Integer.class));
        var body=json.readTree(db.queryForObject("select body from mcp_event_delivery",String.class));
        assertEquals(McpEvents.CHANGE,body.path("name").asString());assertEquals("entry",body.path("data").path("changes").get(0).path("category").asString());
        service.scanAt(scheduled+2000);assertEquals(1,db.queryForObject("select count(*) from mcp_event_delivery",Integer.class));
        assertEquals(1,db.queryForObject("select count(*) from mcp_event_slot",Integer.class)); // scheduled reminder was coalesced
        severity="pass";service.scanAt(scheduled+3000);assertEquals(2,db.queryForObject("select count(*) from mcp_event_delivery",Integer.class));
        service.unsubscribe(grant,a);assertEquals(0,db.queryForObject("select count(*) from mcp_event_delivery",Integer.class));
        db.update("delete from assistant_grant where id='grant'");assertEquals(0,db.queryForObject("select count(*) from mcp_event_subscription",Integer.class));
    }
    @Test void exactDepartureDatesAndPriority(){
        prepare(3);var args=params(McpEvents.DEPARTURE,List.of(7,3,1),"any",URL);Object first=service.subscribe(grant,args);assertEquals(((Map<?,?>)first).get("id"),((Map<?,?>)service.subscribe(grant,args)).get("id"));
        service.scanAt(scheduled-DayDuration());assertEquals(0,db.queryForObject("select count(*) from mcp_event_delivery",Integer.class));
        service.scanAt(scheduled);service.scanAt(scheduled+10000);assertEquals(1,db.queryForObject("select count(*) from mcp_event_delivery",Integer.class));
        var body=json.readTree(db.queryForObject("select body from mcp_event_delivery",String.class));assertEquals(McpEvents.DEPARTURE,body.path("name").asString());assertEquals(3,body.path("data").path("leadDays").asInt());assertEquals(2,body.path("data").path("reminderNumber").asInt());assertEquals(3,body.path("data").path("reminderCount").asInt());
        assertThrows(IllegalArgumentException.class,()->service.subscribe(grant,params(McpEvents.DEPARTURE,List.of(3,3),"any",URL)));
    }
    private long DayDuration(){return 86400000L;}
    @Test void callbackVerificationAndRetryPreserveEventIdentity(){
        prepare(3);var args=params(McpEvents.DEPARTURE,List.of(3),"any",URL);webhook.verified=false;
        assertThrows(McpEvents.CallbackError.class,()->service.subscribe(grant,args));assertEquals(0,db.queryForObject("select count(*) from mcp_event_subscription",Integer.class));
        webhook.verified=true;service.subscribe(grant,args);service.scanAt(scheduled);webhook.status=503;service.deliver();
        assertEquals(1,webhook.delivered.size());assertEquals("pending",db.queryForObject("select status from mcp_event_delivery",String.class));
        db.update("update mcp_event_delivery set next_try=0");webhook.status=200;service.deliver();assertEquals(2,webhook.delivered.size());assertEquals(webhook.delivered.getFirst(),webhook.delivered.getLast());
        assertEquals("sent",db.queryForObject("select status from mcp_event_delivery",String.class));service.deliver();assertEquals(2,webhook.delivered.size());
        service.unsubscribe(grant,args);assertEquals(0,db.queryForObject("select count(*) from mcp_event_delivery",Integer.class));
    }
    @Test void callbacksBlockNonPublicAndSignDeterministically() throws Exception{
        for(String ip:List.of("127.0.0.1","10.0.0.1","169.254.169.254","100.64.0.1","192.168.1.1","198.18.0.1","::1","fc00::1","2001:db8::1"))assertFalse(EventWebhook.publicAddress(InetAddress.getByName(ip)),ip);
        assertTrue(EventWebhook.publicAddress(InetAddress.getByName("8.8.8.8")));assertThrows(IllegalArgumentException.class,()->EventWebhook.callback("http://example.com/"));assertThrows(IllegalArgumentException.class,()->EventWebhook.callback("https://127.0.0.1/"));
        assertThrows(IllegalArgumentException.class,()->EventWebhook.callback("https://username@example.com/"));
        var actual=EventWebhook.sign(SECRET,"event1",123,"{}".getBytes(StandardCharsets.UTF_8));assertTrue(actual.startsWith("v1,"));assertNotEquals(actual,EventWebhook.sign(SECRET,"event2",123,"{}".getBytes(StandardCharsets.UTF_8)));
        var real=new EventWebhook(json,"test storage secret");assertEquals(SECRET,real.decrypt(real.encrypt(SECRET)));assertNotEquals(SECRET,real.encrypt(SECRET));
    }
    @Test void protocolAddsCapabilitiesAndPreservesExistingCalls() throws Exception{
        prepare(3);var grants=new AssistantGrants(db,"https://example.com");var protocol=new EventProtocol(new ToolRegistry(grants,null,json),service,grants,json);
        var req=new MockHttpServletRequest("POST","/mcp");req.setContent("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\"}".getBytes(StandardCharsets.UTF_8));var res=new MockHttpServletResponse();
        protocol.handle(req,res,(r,s)->{assertTrue(new String(r.getInputStream().readAllBytes(),StandardCharsets.UTF_8).contains("initialize"));s.setContentType("application/json");s.getOutputStream().write("{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"capabilities\":{\"tools\":{}}}}".getBytes(StandardCharsets.UTF_8));},grant);
        assertTrue(json.readTree(res.getContentAsByteArray()).path("result").path("capabilities").has("events"));
        req=new MockHttpServletRequest("POST","/mcp");req.setContent("{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"events/list\"}".getBytes(StandardCharsets.UTF_8));res=new MockHttpServletResponse();protocol.handle(req,res,(r,s)->fail("event bypassed"),grant);
        assertEquals(2,json.readTree(res.getContentAsByteArray()).path("result").path("events").size());
    }
}
