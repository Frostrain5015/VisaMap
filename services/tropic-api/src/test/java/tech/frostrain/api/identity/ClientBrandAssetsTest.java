package tech.frostrain.api.identity;

import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class ClientBrandAssetsTest {
    @Test void bundledIconsMatchAliasesAndNeverArbitrarySubstrings() throws Exception {
        assertEquals("workbuddy",AgentLogos.match("WorkBuddy Connector").orElseThrow());
        assertEquals("openai",AgentLogos.match("ChatGPT").orElseThrow());
        assertEquals("claudecode",AgentLogos.match("Claude Code MCP Client").orElseThrow());
        assertEquals("yuanbao",AgentLogos.match("腾讯元宝").orElseThrow());
        assertEquals("qwen",AgentLogos.match("通义千问").orElseThrow());
        assertTrue(AgentLogos.match("unrelated-ChatGPT-clone").isEmpty());
        assertTrue(AgentLogos.match("../openai.svg").isEmpty());
        var catalog=new org.springframework.core.io.ClassPathResource("agent-logos/catalog.txt")
            .getContentAsString(StandardCharsets.UTF_8);
        for(String row:catalog.lines().filter(s->!s.startsWith("#")&&!s.isBlank()).toList()){
            String[] names=row.split("[|]");
            for(String alias:names)assertEquals(names[0],AgentLogos.match(alias).orElseThrow(),alias);
            var asset=AgentLogos.resolve(names[0]).orElseThrow();
            assertTrue(new String(asset.bytes(),StandardCharsets.UTF_8).startsWith("<svg"),names[0]);
        }
    }

    @Test void rejectsPrivateAndDangerousSources() throws Exception {
        for(String url:new String[]{"http://example.com/icon.png","https://127.0.0.1/favicon.ico","https://localhost/favicon.ico",
                "https://foo.internal/a","https://example.com:444/a","https://user@example.com/a","https://example.com/#x","file:///etc/passwd"})
            assertNull(ClientBrandAssets.publicUrl(url),url);
        for(String host:new String[]{"127.0.0.1","10.0.0.1","169.254.169.254","192.168.0.1","100.64.0.1","::1","fc00::1"})
            assertFalse(ClientBrandAssets.publicAddress(InetAddress.getByName(host)),host);
        assertTrue(ClientBrandAssets.publicAddress(InetAddress.getByName("8.8.8.8")));
        assertNull(ClientBrandAssets.favicon("http://127.0.0.1:1234/callback"));
        assertEquals(URI.create("https://example.com/favicon.ico"),ClientBrandAssets.favicon("https://example.com/callback"));
    }

    @Test void acceptsDeclaredFaviconAndSafeInlineSvg() {
        URI page=URI.create("https://example.com/page/index.html");
        assertEquals(URI.create("https://example.com/img/logo.svg"),
            ClientBrandAssets.declaredIcon(page,"<head><link rel='shortcut icon' href='/img/logo.svg'></head>"));
        assertNull(ClientBrandAssets.declaredIcon(page,"<link rel='icon' href='http://127.0.0.1/img.png'>"));
        String safe="<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><path d='M0 0H16V16Z'/></svg>";
        byte[] bytes=safe.getBytes(StandardCharsets.UTF_8);
        assertEquals("image/svg+xml",ClientBrandAssets.checkedImage(bytes).orElseThrow().type());
        String inline="data:image/svg+xml;base64,"+Base64.getEncoder().encodeToString(bytes);
        assertTrue(ClientBrandAssets.inlineImage(inline).isPresent());
        assertTrue(ClientBrandAssets.checkedImage("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>".getBytes(StandardCharsets.UTF_8)).isEmpty());
        assertTrue(ClientBrandAssets.checkedImage("<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8)).isEmpty());
        assertTrue(ClientBrandAssets.checkedImage("<svg xmlns='http://www.w3.org/2000/svg'><image href='https://evil.example/a'/></svg>".getBytes(StandardCharsets.UTF_8)).isEmpty());
    }
}
