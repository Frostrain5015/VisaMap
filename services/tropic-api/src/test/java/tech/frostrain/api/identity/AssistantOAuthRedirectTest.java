package tech.frostrain.api.identity;

import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AssistantOAuthRedirectTest {
    private final JsonMapper json=JsonMapper.builder().build();
    private JdbcTemplate db;
    private MockMvc mvc;

    @BeforeEach void setup(){
        var ds=new DriverManagerDataSource("jdbc:h2:mem:oauth"+UUID.randomUUID()+";MODE=PostgreSQL;DB_CLOSE_DELAY=-1","sa","");
        db=new JdbcTemplate(ds);
        new ResourceDatabasePopulator(new ClassPathResource("db/migration/V3__assistants.sql"),
            new ClassPathResource("db/migration/V6__assistant_client_brand.sql"),new ClassPathResource("db/migration/V8__assistant_scope.sql")).execute(ds);
        mvc=MockMvcBuilders.standaloneSetup(new AssistantOAuth(db,new AssistantGrants(db,"https://tropic.example"),json)).build();
    }

    private String registration(String name,String uri){
        return json.writeValueAsString(java.util.Map.of("client_name",name,"redirect_uris",java.util.List.of(uri),"token_endpoint_auth_method","none"));
    }

    @Test void workBuddyDeepLinkTriggersSafeLoopbackFallback() throws Exception {
        mvc.perform(post("/oauth/register").contentType("application/json")
                .content(registration("WorkBuddy","workbuddy://mcp/custom-mcp%3Atropic/oauth/callback")))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.error").value("invalid_redirect_uri"));
        assertEquals(0,db.queryForObject("select count(*) from assistant_client",Integer.class));

        var created=mvc.perform(post("/oauth/register").contentType("application/json")
                .content(registration("WorkBuddy","http://127.0.0.1:48652/oauth/callback")))
            .andExpect(status().isCreated()).andReturn();
        String id=json.readTree(created.getResponse().getContentAsString()).path("client_id").asString();
        mvc.perform(get("/oauth/authorize").param("client_id",id)
                .param("redirect_uri","http://127.0.0.1:48653/oauth/callback")
                .param("response_type","code").param("code_challenge_method","S256").param("code_challenge","a".repeat(43)))
            .andExpect(status().isFound()).andExpect(redirectedUrl("/?connect"));
        mvc.perform(get("/oauth/authorize").param("client_id",id)
                .param("redirect_uri","http://127.0.0.1:48653/wrong")
                .param("response_type","code").param("code_challenge_method","S256").param("code_challenge","a".repeat(43)))
            .andExpect(status().isBadRequest());
    }

    @Test void expiredBearerCannotReadOrWriteEvenWithLiveRefreshWindow(){
        var grants=new AssistantGrants(db,"https://tropic.example");
        String token="a".repeat(43);
        db.update("insert into assistant_client values('client','name','[]',0)");
        db.update("insert into assistant_grant(id,subject,client,scope,redirect_uri,challenge,expires,deadline,access_hash) values('grant','user','client','full','uri','test',?,?,?)",
            System.currentTimeMillis()+60000,System.currentTimeMillis()+86400000,AssistantGrants.hash(token));
        var grant=grants.resolve("Bearer "+token);
        assertNotNull(grant);
        db.update("update assistant_grant set expires=0");
        assertNull(grants.resolve("Bearer "+token));
        assertFalse(grants.allow(grant,"check_entry",false));
        assertFalse(grants.allow(grant,"record_visit",true));
        assertFalse(grants.isReadOnly(grant));
    }

    @Test void preservesRedirectSecurity() throws Exception {
        assertTrue(AssistantOAuth.matchesRegisteredRedirect("http://127.0.0.1:1234/callback","http://127.0.0.1:5678/callback"));
        assertFalse(AssistantOAuth.matchesRegisteredRedirect("http://127.0.0.1:1234/callback","http://localhost:5678/callback"));
        assertFalse(AssistantOAuth.matchesRegisteredRedirect("http://127.0.0.1:1234/callback","http://127.0.0.1:5678/callback?unexpected=1"));
        assertFalse(AssistantOAuth.matchesRegisteredRedirect("https://chatgpt.com/callback","https://chatgpt.com:444/callback"));
        // The current open registration policy does not grant access. Every client
        // still requires a user decision, PKCE and an exactly bound token exchange.
        mvc.perform(post("/oauth/register").contentType("application/json")
                .content(registration("Unknown client","http://127.0.0.1:48652/oauth/callback")))
            .andExpect(status().isCreated());
        assertEquals(0,db.queryForObject("select count(*) from assistant_grant",Integer.class));
    }

    @Test void optionalLogoMetadataIsStoredAndExposedWithoutFetching() throws Exception {
        String body=json.writeValueAsString(java.util.Map.of("client_name","Actual Client Name",
            "redirect_uris",java.util.List.of("http://127.0.0.1:48652/oauth/callback"),
            "logo_uri","https://assets.example.com/my-icon.svg","client_uri","https://example.com/about"));
        var created=mvc.perform(post("/oauth/register").contentType("application/json").content(body))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.logo_uri").value("https://assets.example.com/my-icon.svg")).andReturn();
        String id=json.readTree(created.getResponse().getContentAsString()).path("client_id").asString();
        var authorized=mvc.perform(get("/oauth/authorize").param("client_id",id)
                .param("redirect_uri","http://127.0.0.1:48652/oauth/callback")
                .param("response_type","code").param("code_challenge_method","S256").param("code_challenge","a".repeat(43)))
            .andExpect(status().isFound()).andReturn();
        mvc.perform(get("/api/v2/connections/request").session((org.springframework.mock.web.MockHttpSession)authorized.getRequest().getSession()))
            .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Actual Client Name"))
            .andExpect(jsonPath("$.icon").value("/api/v2/connections/icon/"+id));
        mvc.perform(get("/api/v2/connections/icon/"+id).principal(()->"unrelated")).andExpect(status().isNotFound());
    }
}
