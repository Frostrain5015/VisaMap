package tech.frostrain.api.mcp;

import java.io.IOException;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Instant;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.*;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.classic.methods.HttpPost;
import org.apache.hc.client5.http.config.*;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.http.ContentType;
import org.apache.hc.core5.http.io.entity.ByteArrayEntity;
import org.apache.hc.core5.util.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClientException;
import tech.frostrain.api.gateway.WorkerClients.Notifications;
import tech.frostrain.contracts.Messages.WebhookChallenge;
import tech.frostrain.contracts.Messages.WebhookDelivery;
import tools.jackson.databind.json.JsonMapper;

/**
 * Webhook 凭据保护与投递门面：
 * 本地负责 AES-GCM 回调密钥加解密与格式预检，真实公网出网验证与投递统一委托给 tropic-notifier 微服务执行。
 */
@Component
public class EventWebhook {
    private static final SecureRandom RANDOM=new SecureRandom();
    private final JsonMapper json;
    private final SecretKeySpec storageKey;
    private final Notifications worker;
    public record Response(int status,byte[] body) {}

    EventWebhook(JsonMapper json,String storageSecret){
        this(json,storageSecret,null);
    }

    @Autowired
    public EventWebhook(JsonMapper json,@Value("${mcp.events.storage-key:${gateway.notifier.secret}}") String storageSecret,Notifications worker){
        this.json=json;
        this.worker=worker;
        if(storageSecret==null||storageSecret.isBlank())throw new IllegalArgumentException("Missing event storage key");
        try{storageKey=new SecretKeySpec(MessageDigest.getInstance("SHA-256").digest(("tropic-event-storage-v1:"+storageSecret).getBytes(StandardCharsets.UTF_8)),"AES");}
        catch(GeneralSecurityException e){throw new IllegalStateException(e);}
    }
    public String encrypt(String secret){
        try{byte[] nonce=new byte[12];RANDOM.nextBytes(nonce);var cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,storageKey,new GCMParameterSpec(128,nonce));
            byte[] encrypted=cipher.doFinal(secret.getBytes(StandardCharsets.UTF_8));
            byte[] result=Arrays.copyOf(nonce,nonce.length+encrypted.length);System.arraycopy(encrypted,0,result,nonce.length,encrypted.length);
            return Base64.getEncoder().encodeToString(result);
        }catch(GeneralSecurityException e){throw new IllegalStateException("Cannot protect callback key",e);}
    }
    public String decrypt(String encrypted){
        try{byte[] bytes=Base64.getDecoder().decode(encrypted);var cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,storageKey,new GCMParameterSpec(128,Arrays.copyOf(bytes,12)));
            return new String(cipher.doFinal(Arrays.copyOfRange(bytes,12,bytes.length)),StandardCharsets.UTF_8);
        }catch(GeneralSecurityException|IllegalArgumentException e){throw new IllegalStateException("Cannot decrypt callback key",e);}
    }
    static byte[] signingKey(String secret){
        if(secret==null||!secret.startsWith("whsec_"))throw new IllegalArgumentException("Invalid webhook secret");
        byte[] bytes=Base64.getDecoder().decode(secret.substring(6));
        if(bytes.length<24||bytes.length>64)throw new IllegalArgumentException("Invalid webhook secret");
        return bytes;
    }
    static URI callback(String url){
        if(url==null||url.length()>2048)throw new IllegalArgumentException("Invalid callback URL");
        URI uri=URI.create(url);
        if(!"https".equalsIgnoreCase(uri.getScheme())||uri.getHost()==null||uri.getHost().isBlank()||uri.getUserInfo()!=null||uri.getFragment()!=null||
            (uri.getPort()!=-1&&uri.getPort()!=443)||uri.getHost().contains(":")||uri.getHost().matches("[0-9.]+"))throw new IllegalArgumentException("Callback requires HTTPS on port 443");
        return uri;
    }
    static boolean publicAddress(InetAddress address){
        if(address.isAnyLocalAddress()||address.isLoopbackAddress()||address.isLinkLocalAddress()||address.isSiteLocalAddress()||address.isMulticastAddress())return false;
        byte[] b=address.getAddress();int a=b[0]&255,c=b[1]&255,d=b[2]&255;
        if(b.length==4)return a>0&&a<224&&a!=10&&a!=127&&!(a==100&&c>=64&&c<=127)&&!(a==169&&c==254)&&!(a==172&&c>=16&&c<=31)&&
            !(a==192&&(c==0||c==168||c==88&&d==99))&&!(a==198&&(c==18||c==19||c==51&&d==100))&&!(a==203&&c==0&&d==113);
        // IPv6 仅全球单播，排除特殊转换、文档及非公网用途网段。
        return b.length==16&&(a&0xe0)==0x20&&!(a==0x20&&c==0x02)&&!(a==0x20&&c==0x01&&(d<0x02||d==0x0d&&(b[3]&255)==0xb8));
    }
    static String sign(String secret,String id,long timestamp,byte[] body){
        byte[] key=signingKey(secret);
        try{var mac=Mac.getInstance("HmacSHA256");mac.init(new SecretKeySpec(key,"HmacSHA256"));
            mac.update((id+"."+timestamp+".").getBytes(StandardCharsets.UTF_8));return "v1,"+Base64.getEncoder().encodeToString(mac.doFinal(body));
        }catch(GeneralSecurityException e){throw new IllegalStateException(e);}finally{Arrays.fill(key,(byte)0);}
    }
    Response post(String url,String secret,String subscription,String id,byte[] body) throws IOException {
        URI uri=callback(url); if(body.length>256*1024)throw new IllegalArgumentException("Event exceeds 256 KiB");
        if(worker!=null){
            try{
                int status=worker.deliverWebhook(new WebhookDelivery(uri.toString(),secret,subscription,id,new String(body,StandardCharsets.UTF_8)));
                return new Response(status,new byte[0]);
            }catch(RestClientException ex){
                throw new IOException("Notifier webhook delivery failed",ex);
            }
        }
        DnsResolver resolver=new DnsResolver(){
            @Override public InetAddress[] resolve(String host)throws UnknownHostException{
                if(!host.equalsIgnoreCase(uri.getHost()))throw new UnknownHostException("Unexpected callback host");
                InetAddress[] addresses=InetAddress.getAllByName(host);
                if(addresses.length==0||Arrays.stream(addresses).anyMatch(a->!publicAddress(a)))throw new UnknownHostException("Non-public callback address");
                return addresses;
            }
            @Override public String resolveCanonicalHostname(String host){return host;}
        };
        var manager=PoolingHttpClientConnectionManagerBuilder.create().setDnsResolver(resolver)
            .setDefaultConnectionConfig(ConnectionConfig.custom().setConnectTimeout(Timeout.ofSeconds(4)).setSocketTimeout(Timeout.ofSeconds(6)).build()).build();
        try(var client=HttpClients.custom().setConnectionManager(manager).disableRedirectHandling().disableAutomaticRetries().disableCookieManagement()
            .setDefaultRequestConfig(RequestConfig.custom().setConnectionRequestTimeout(Timeout.ofSeconds(2)).setResponseTimeout(Timeout.ofSeconds(8)).build()).build()){
            var request=new HttpPost(uri);long ts=Instant.now().getEpochSecond();
            request.setHeader("webhook-id",id);request.setHeader("webhook-timestamp",Long.toString(ts));
            request.setHeader("webhook-signature",sign(secret,id,ts,body));request.setHeader("X-MCP-Subscription-Id",subscription);
            request.setEntity(new ByteArrayEntity(body,ContentType.APPLICATION_JSON));
            return client.execute(request,response->{var entity=response.getEntity();byte[] data=new byte[0];
                if(entity!=null)try(var stream=entity.getContent()){data=stream.readNBytes(4097);}
                if(data.length>4096)throw new IOException("Callback response too large");return new Response(response.getCode(),data);});
        }
    }
    boolean verify(String url,String secret,String subscription){
        URI uri=callback(url);
        signingKey(secret);
        if(worker!=null){
            try{
                return worker.verifyWebhook(new WebhookChallenge(uri.toString(),secret,subscription));
            }catch(RestClientException ex){
                return false;
            }
        }
        byte[] nonce=new byte[32];RANDOM.nextBytes(nonce);String challenge=Base64.getUrlEncoder().withoutPadding().encodeToString(nonce);
        try{var answer=post(url,secret,subscription,"verify_"+UUID.randomUUID(),json.writeValueAsBytes(Map.of("type","verification","challenge",challenge)));
            if(answer.status()<200||answer.status()>=300)return false;
            String echoed=json.readTree(answer.body()).path("challenge").asString("");
            return MessageDigest.isEqual(challenge.getBytes(StandardCharsets.UTF_8),echoed.getBytes(StandardCharsets.UTF_8));
        }catch(IOException|RuntimeException e){return false;}
    }
}
