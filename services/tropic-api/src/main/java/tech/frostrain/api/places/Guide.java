package tech.frostrain.api.places;

import java.util.*;
import java.text.Normalizer;
import java.nio.file.Path;
import java.io.IOException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 城市目录增量由地图同源生成，接口只接受目录中的城市及稳定景点键。 */
@Service
public class Guide {
    public record Sight(String siteId,String name,String area,String category,double lng,double lat,int index) {}
    public record City(long cityId,String code,String name,String en,double lng,double lat,List<Sight> sites) {}
    private record Match(String text,Object value) {}
    private final Map<Long,City> cities=new LinkedHashMap<>();
    private final Map<String,Sight> sights=new HashMap<>();
    private final List<Match> search=new ArrayList<>();
    private final Map<Long,Long> redirects=new HashMap<>();
    private final JsonNode guide;
    private final JsonNode region;

    public Guide(@Value("${atlas.path}") Path root,JsonMapper json) throws IOException {
        guide=json.readTree(root.resolve("guide.json").toFile());
        var raw=json.readTree(root.resolve("directory.json").toFile());
        region=raw.required("region");
        for(var entry:guide.required("destinations").properties()){
            var d=entry.getValue();
            search.add(new Match(fold(entry.getKey()+"|"+d.path("name").asString()+"|"+d.path("english").asString()+"|"+d.path("aliases")),
                Map.of("kind","destination","code",entry.getKey(),"name",d.path("name"),"region",d.path("region"))));
        }
        var rest=new ArrayList<Match>();
        for(var country:raw.required("gaz").properties()) for(var row:country.getValue()){
            long id=row.get(0).asLong();
            var patch=guide.required("cities").path(Long.toString(id));
            if(patch.has("redirect")) { redirects.put(id,patch.path("redirect").asLong());continue; }
            String code=patch.path("code").asString(country.getKey());
            String en=patch.path("en").asString(row.get(1).asString());
            String name=patch.path("name").asString(row.get(2).asString());
            if(name.isBlank()) name=en;
            var list=new ArrayList<Sight>();
            for(var item:patch.path("sites")){
                String key="site-"+id+"-"+item.get(0).asString();
                var site=new Sight(key,item.get(0).asString(),item.path(1).asString(""),item.path(2).asString(""),
                    item.get(3).asDouble(),item.get(4).asDouble(),list.size());
                sights.put(key,site);
                list.add(site);
                search.add(new Match(fold(site.name()+"|"+item.path(6).asString("")),Map.of("kind","site","code",code,"cityId",id,"city",name,"site",site)));
            }
            cities.put(id,new City(id,code,name,en,row.get(3).asDouble(),row.get(4).asDouble(),List.copyOf(list)));
            (patch.path("featured").asBoolean(false)?search:rest).add(new Match(fold(name+"|"+en+"|"+patch.path("aliases")),
                Map.of("kind","city","code",code,"cityId",id,"name",name,"english",en)));
        }
        search.addAll(rest);
    }
    private static String fold(String input){
        return Normalizer.normalize(input.toLowerCase(Locale.ROOT),Normalizer.Form.NFKD).replaceAll("[\\p{M}\\s-]","");
    }
    public List<Object> search(String query){
        String q=fold(query);
        if(q.isEmpty()) throw new IllegalArgumentException("请输入地点");
        var exact=new ArrayList<Object>();
        var more=new ArrayList<Object>();
        for(var hit:search){
            if(!hit.text.contains(q)) continue;
            if(hit.text.startsWith(q+"|") || hit.text.contains("|"+q+"|")) exact.add(hit.value);
            else if(more.size()<25) more.add(hit.value);
            if(exact.size()>=25) break;
        }
        exact.addAll(more);
        return exact.stream().limit(25).toList();
    }
    public City city(long id){
        City c=cities.get(redirects.getOrDefault(id,id));
        if(c==null) throw new IllegalArgumentException("请先搜索有效城市");
        return c;
    }
    public Sight sight(String key){
        var s=sights.get(key);
        if(s==null) throw new IllegalArgumentException("未找到景点");
        return s;
    }
    public Object favorite(String key){ return sights.containsKey(key)?sights.get(key):key; }
    public JsonNode destination(String code){ return guide.path("destinations").path(code); }
    public String base(String code){return code.split("-")[0];}
    public JsonNode advisory(String code){ return guide.path("advisories").path(base(code)); }
    public JsonNode methods(String code){ return guide.path("payments").path(base(code)); }
    public JsonNode region(String code){ return region.path(base(code)); }
    public Collection<String> codes(){return guide.path("destinations").propertyNames();}
    public List<City> featured(String code){
        return cities.values().stream().filter(c->c.code().equals(code)&&!c.sites().isEmpty()).limit(15).toList();
    }
}
