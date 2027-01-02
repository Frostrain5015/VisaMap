package tech.frostrain.api.identity;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;
import org.springframework.core.io.ClassPathResource;

/** 仅用于展示。客户端名称可以自报，不能据此授予权限或认定发布者身份。 */
final class AgentLogos {
    private static final String ROOT="agent-logos/";
    private static final Pattern SEPARATORS=Pattern.compile("[\\s._()/\\-]+");
    private static final Pattern SUFFIX=Pattern.compile("(?:mcp|connector|client|desktop|客户端|连接器)+$");
    private static final Map<String,String> ALIASES=loadCatalog();
    private static final Map<String,ClientBrandAssets.Asset> CACHE=new ConcurrentHashMap<>();

    private AgentLogos(){}

    private static String normalize(String label){
        return SEPARATORS.matcher(Normalizer.normalize(label,Normalizer.Form.NFKC)
            .toLowerCase(Locale.ROOT)).replaceAll("");
    }

    private static Map<String,String> loadCatalog(){
        var aliases=new HashMap<String,String>();
        try(var reader=new BufferedReader(new InputStreamReader(
                new ClassPathResource(ROOT+"catalog.txt").getInputStream(),StandardCharsets.UTF_8))){
            for(String line:reader.lines().toList()){
                if(line.isBlank()||line.startsWith("#"))continue;
                String[] names=line.split("\\|");
                String key=names[0];
                if(!key.matches("[a-z0-9]+"))throw new IllegalStateException("Invalid icon key: "+key);
                for(String name:names){
                    String prev=aliases.putIfAbsent(normalize(name),key);
                    if(prev!=null&&!prev.equals(key))throw new IllegalStateException("Duplicate icon alias: "+name);
                }
            }
        }catch(IOException ex){throw new UncheckedIOException(ex);}
        return Map.copyOf(aliases);
    }

    // 先查完整名称，避免 Claude Code、GitHub Copilot 等被归到母品牌。
    static Optional<String> match(String label){
        String name=normalize(label);
        String key=ALIASES.get(name);
        if(key==null)key=ALIASES.get(SUFFIX.matcher(name).replaceFirst(""));
        return Optional.ofNullable(key);
    }

    static Optional<ClientBrandAssets.Asset> resolve(String label){
        // 文件名只来自应用内目录，禁止拿客户端提供的名称拼接资源路径。
        return match(label).map(key->CACHE.computeIfAbsent(key,k->{
            try {
                byte[] bytes=new ClassPathResource(ROOT+k+".svg").getContentAsByteArray();
                return new ClientBrandAssets.Asset(bytes,"image/svg+xml");
            }catch(IOException ex){return null;}
        }));
    }
}
