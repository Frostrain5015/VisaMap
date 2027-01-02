package tech.frostrain.api.identity;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.Semaphore;
import java.util.regex.Pattern;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.config.*;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.util.Timeout;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

/** Best-effort, bounded favicon retrieval. Client metadata is not an identity assertion. */
final class ClientBrandAssets {
    static final int MAX_BYTES=128*1024;
    private static final int MAX_CACHE=96;
    private static final long SUCCESS_TTL=24*60*60*1000L, FAIL_TTL=10*60*1000L;
    private final Semaphore slots=new Semaphore(4);
    private final Map<String,CacheEntry> cache=new LinkedHashMap<>(16,.75f,true);
    record Asset(byte[] bytes,String type) {}
    private record CacheEntry(Optional<Asset> value,long expires) {}
    private record Response(byte[] bytes,String type,URI location) {}

    /** Only public-domain HTTPS origins on port 443; resolve/validate IPs again before connecting. */
    static URI publicUrl(String value){
        try {
            if(value==null || value.isBlank() || value.length()>2048) return null;
            URI uri=URI.create(value);
            String host=uri.getHost();
            if(!"https".equalsIgnoreCase(uri.getScheme()) || host==null ||
                uri.getUserInfo()!=null || uri.getFragment()!=null ||
                (uri.getPort()!=-1 && uri.getPort()!=443)) return null;
            host=host.toLowerCase(Locale.ROOT);
            if(!host.contains(".") || host.contains(":") || host.matches("[0-9.]+") ||
                host.endsWith(".local") || host.endsWith(".localhost") || host.endsWith(".internal")) return null;
            return uri;
        } catch(IllegalArgumentException e){return null;}
    }

    static String metadata(String value){
        URI uri=publicUrl(value);
        return uri==null?null:uri.toString();
    }

    static URI favicon(String url){
        URI uri=publicUrl(url);
        return uri==null?null:uri.resolve("/favicon.ico");
    }

    static boolean hasCandidate(String logo,String site,String callback){
        return publicUrl(logo)!=null || (logo!=null&&logo.startsWith("data:image/")) || favicon(site)!=null || favicon(callback)!=null;
    }

    static boolean publicAddress(InetAddress address){
        if(address.isAnyLocalAddress()||address.isLoopbackAddress()||address.isLinkLocalAddress()||
            address.isSiteLocalAddress()||address.isMulticastAddress()) return false;
        byte[] b=address.getAddress();
        int a=b[0]&255,c=b[1]&255,d=b[2]&255;
        if(b.length==4) return a>0&&a<224&&a!=10&&a!=127&&
            !(a==100&&c>=64&&c<=127)&&!(a==169&&c==254)&&!(a==172&&c>=16&&c<=31)&&
            !(a==192&&(c==0||c==168||c==88&&d==99))&&!(a==198&&(c==18||c==19||c==51&&d==100))&&
            !(a==203&&c==0&&d==113);
        return b.length==16&&(a&0xe0)==0x20&&!(a==0x20&&c==0x02)&&
            !(a==0x20&&c==0x01&&(d<0x02||d==0x0d&&(b[3]&255)==0xb8));
    }

    static Optional<Asset> inlineImage(String src){
        if(src==null||!src.startsWith("data:image/")||src.length()>MAX_BYTES*2) return Optional.empty();
        int comma=src.indexOf(',');
        if(comma<0||!src.substring(0,comma).endsWith(";base64")) return Optional.empty();
        try{return checkedImage(Base64.getDecoder().decode(src.substring(comma+1)));}
        catch(IllegalArgumentException e){return Optional.empty();}
    }

    static String runtimeIcon(String src){
        if(publicUrl(src)!=null) return src;
        return inlineImage(src).isPresent()?src:null;
    }

    Optional<Asset> resolve(String logo,String site,String callback){
        Optional<Asset> inline=inlineImage(logo);
        if(inline.isPresent()) return inline;
        LinkedHashSet<URI> candidates=new LinkedHashSet<>();
        if(publicUrl(logo)!=null) candidates.add(publicUrl(logo));
        if(favicon(site)!=null) candidates.add(favicon(site));
        if(favicon(callback)!=null) candidates.add(favicon(callback));
        URI homepage=publicUrl(site);
        if(homepage==null && publicUrl(callback)!=null) homepage=publicUrl(callback).resolve("/");
        if(candidates.isEmpty()&&homepage==null) return Optional.empty();
        String key=candidates.toString()+"|"+homepage;
        long now=System.currentTimeMillis();
        synchronized(cache){
            CacheEntry old=cache.get(key);
            if(old!=null && old.expires()>now) return old.value();
        }
        if(!slots.tryAcquire()) return Optional.empty();
        Optional<Asset> result=Optional.empty();
        try {
            long end=System.nanoTime()+8_000_000_000L;
            for(URI uri:candidates){
                if(System.nanoTime()>end) break;
                result=tryImage(uri,end);
                if(result.isPresent()) break;
            }
            // Like a browser: use the website's declared rel=icon when favicon.ico is absent.
            if(result.isEmpty()&&homepage!=null&&System.nanoTime()<end){
                Response page=fetch(homepage,end,2);
                if(page!=null && page.type().startsWith("text/html")){
                    URI icon=declaredIcon(homepage,new String(page.bytes(),StandardCharsets.UTF_8));
                    if(icon!=null && !candidates.contains(icon)) result=tryImage(icon,end);
                }
            }
        } catch(Exception ignored) {
            // An unreachable or invalid icon must never prevent OAuth or consent.
        } finally {slots.release();}
        synchronized(cache){
            cache.put(key,new CacheEntry(result,System.currentTimeMillis()+(result.isPresent()?SUCCESS_TTL:FAIL_TTL)));
            while(cache.size()>MAX_CACHE) cache.remove(cache.keySet().iterator().next());
        }
        return result;
    }

    private Optional<Asset> tryImage(URI uri,long end){
        try{
            Response response=fetch(uri,end,2);
            if(response!=null && response.location()==null) return checkedImage(response.bytes());
        }catch(IOException|RuntimeException ignored){}
        return Optional.empty();
    }

    private Response fetch(URI initial,long end,int redirects)throws IOException {
        URI uri=initial;
        for(int hop=0;hop<=redirects&&System.nanoTime()<end;hop++){
            if(publicUrl(uri.toString())==null) return null;
            final URI target=uri;
            // Pin exactly the validated answers, including across proxy and DNS-rebinding attempts.
            DnsResolver resolver=new DnsResolver(){
                @Override public InetAddress[] resolve(String host)throws UnknownHostException{
                    if(!host.equalsIgnoreCase(target.getHost())) throw new UnknownHostException("Unexpected favicon host");
                    InetAddress[] addresses=InetAddress.getAllByName(host);
                    if(addresses.length==0||Arrays.stream(addresses).anyMatch(a->!publicAddress(a)))
                        throw new UnknownHostException("Non-public favicon address");
                    return addresses;
                }
                @Override public String resolveCanonicalHostname(String host)throws UnknownHostException{
                    if(!host.equalsIgnoreCase(target.getHost())) throw new UnknownHostException("Unexpected favicon host");
                    return host;
                }
            };
            var manager=PoolingHttpClientConnectionManagerBuilder.create().setDnsResolver(resolver)
                .setDefaultConnectionConfig(ConnectionConfig.custom().setConnectTimeout(Timeout.ofSeconds(2))
                    .setSocketTimeout(Timeout.ofSeconds(2)).build()).build();
            try(var client=HttpClients.custom().setConnectionManager(manager).disableRedirectHandling()
                .disableAutomaticRetries().disableCookieManagement().disableContentCompression()
                .setDefaultRequestConfig(RequestConfig.custom().setResponseTimeout(Timeout.ofSeconds(2))
                    .setConnectionRequestTimeout(Timeout.ofSeconds(1)).build()).build()){
                var request=new HttpGet(uri);
                request.setHeader("Accept","image/*, text/html;q=0.6");
                request.setHeader("User-Agent","Tropic-Favicon/1.0");
                Response response=client.execute(request,r->{
                    if(r.getCode()>=300&&r.getCode()<400){
                        var location=r.getFirstHeader("Location");
                        return location==null?null:new Response(new byte[0],"",target.resolve(location.getValue()));
                    }
                    if(r.getCode()!=200||r.getEntity()==null||r.getEntity().getContentLength()>MAX_BYTES) return null;
                    String type=Objects.toString(r.getEntity().getContentType(),"").toLowerCase(Locale.ROOT);
                    try(var stream=r.getEntity().getContent();var out=new ByteArrayOutputStream()){
                        byte[] buffer=new byte[4096];int n;
                        while((n=stream.read(buffer))!=-1){
                            if(out.size()+n>MAX_BYTES||System.nanoTime()>end) return null;
                            out.write(buffer,0,n);
                        }
                        return new Response(out.toByteArray(),type,null);
                    }
                });
                if(response==null||response.location()==null) return response;
                uri=response.location();
            }
        }
        return null;
    }

    private static final Pattern LINK=Pattern.compile("<link\\b[^>]{0,4096}>",Pattern.CASE_INSENSITIVE);
    private static final Pattern ATTR=Pattern.compile("([a-z][a-z0-9:_-]*)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))",Pattern.CASE_INSENSITIVE);
    static URI declaredIcon(URI page,String html){
        var links=LINK.matcher(html);
        while(links.find()){
            Map<String,String> attrs=new HashMap<>();
            var a=ATTR.matcher(links.group());
            while(a.find()) attrs.putIfAbsent(a.group(1).toLowerCase(Locale.ROOT),
                a.group(2)!=null?a.group(2):a.group(3)!=null?a.group(3):a.group(4));
            if(!Arrays.asList(attrs.getOrDefault("rel","").toLowerCase(Locale.ROOT).split("\\s+")).contains("icon")) continue;
            try {
                String href=attrs.get("href");
                if(href!=null){
                    URI result=publicUrl(page.resolve(href.replace("&amp;","&")).toString());
                    if(result!=null) return result;
                }
            } catch(IllegalArgumentException ignored){}
        }
        return null;
    }

    static Optional<Asset> checkedImage(byte[] b){
        if(b==null||b.length<12||b.length>MAX_BYTES) return Optional.empty();
        if(starts(b,137,80,78,71,13,10,26,10)) return Optional.of(new Asset(b,"image/png"));
        if(starts(b,255,216,255)) return Optional.of(new Asset(b,"image/jpeg"));
        if(starts(b,71,73,70,56)) return Optional.of(new Asset(b,"image/gif"));
        if(starts(b,82,73,70,70)&&b[8]=='W'&&b[9]=='E'&&b[10]=='B'&&b[11]=='P')
            return Optional.of(new Asset(b,"image/webp"));
        if(starts(b,0,0,1,0)) return Optional.of(new Asset(b,"image/x-icon"));
        if(safeSvg(b)) return Optional.of(new Asset(b,"image/svg+xml"));
        return Optional.empty();
    }
    private static boolean starts(byte[] b,int... prefix){
        if(b.length<prefix.length) return false;
        for(int i=0;i<prefix.length;i++) if((b[i]&255)!=prefix[i]) return false;
        return true;
    }
    private static boolean safeSvg(byte[] b){
        String text=new String(b,StandardCharsets.UTF_8).stripLeading();
        if(!text.startsWith("<svg")&&!text.startsWith("<?xml")) return false;
        try{
            var f=DocumentBuilderFactory.newInstance();
            f.setNamespaceAware(true);
            f.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING,true);
            f.setFeature("http://apache.org/xml/features/disallow-doctype-decl",true);
            f.setXIncludeAware(false);f.setExpandEntityReferences(false);
            f.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD,"");f.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA,"");
            var builder=f.newDocumentBuilder();
            builder.setErrorHandler(new org.xml.sax.helpers.DefaultHandler(){
                @Override public void error(org.xml.sax.SAXParseException e)throws org.xml.sax.SAXException{throw e;}
                @Override public void fatalError(org.xml.sax.SAXParseException e)throws org.xml.sax.SAXException{throw e;}
            });
            var doc=builder.parse(new ByteArrayInputStream(b));
            if(!"svg".equals(doc.getDocumentElement().getLocalName()) ||
                !"http://www.w3.org/2000/svg".equals(doc.getDocumentElement().getNamespaceURI())) return false;
            NodeList elements=doc.getElementsByTagName("*");
            for(int i=0;i<elements.getLength();i++){
                Element el=(Element)elements.item(i);
                String tag=el.getLocalName().toLowerCase(Locale.ROOT);
                if(Set.of("script","foreignobject","iframe","image","object","embed","a","animate","animatetransform","set").contains(tag)) return false;
                var attrs=el.getAttributes();
                for(int j=0;j<attrs.getLength();j++){
                    var attr=attrs.item(j);
                    String name=attr.getLocalName().toLowerCase(Locale.ROOT);
                    if(name.startsWith("on") || "href".equals(name)&&!attr.getNodeValue().startsWith("#")) return false;
                }
            }
            return true;
        }catch(Exception ignored){return false;}
    }
}
