package tech.frostrain.api.briefing;

import java.time.LocalDate;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import tech.frostrain.api.places.Guide;
import tech.frostrain.contracts.Messages.Forecast;

/** 支付工具缺口由服务端判断，网页和助手共用同一种结果。未收录的地区不虚构通用持卡率。 */
@RestController
public record TravelChecks(Guide guide) {
    public record Alert(String severity,String summary,String detail) {}
    public Alert payment(String code,List<String> tools){
        if("CN".equals(code))return new Alert("domestic","境内支付","无需评估跨境支付");
        var profile=guide.methods(code);
        var region=guide.region(code);
        var major=new ArrayList<String>();
        var medium=new ArrayList<String>();
        for(var m:profile.path("methods")){
            var matches=m.path("matches");
            if(matches.isEmpty() || matches.values().stream().anyMatch(t->tools.contains(t.asString()))) continue;
            int share=m.path("share").asInt(0);
            if(share>=50) major.add(m.path("title").asString());
            else if(share>=25) medium.add(m.path("title").asString());
        }
        if(!major.isEmpty()) return new Alert("red","缺少当地主流支付","未配备 "+String.join("、",major));
        if(!medium.isEmpty()) return new Alert("yellow","缺少当地常用支付","建议补充 "+String.join("、",medium));
        String currency=profile.path("name").asString(region.path(4).asString(""))+" "+profile.path("code").asString(region.path(5).asString(""));
        if(profile.isMissingNode()) return new Alert("neutral",currency.isBlank()?"暂无支付资料":currency,"暂缺当地渠道数据");
        return new Alert("pass",currency,"已具备当地主流支付方式");
    }
    @PostMapping("/api/v2/briefings/payments")
    public Map<String,Alert> payments(@RequestBody List<String> tools){
        if(tools.size()>8) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST);
        var out=new HashMap<String,Alert>();
        for(String code:guide.codes()) if(!guide.methods(code).isMissingNode()||!guide.region(code).isMissingNode())
            out.put(code,payment(code,tools));
        return out;
    }

    /** 只评估实际覆盖的旅行日，区分未来无预报、部分覆盖与服务故障。 */
    public static Map<String,Object> weather(Forecast f,LocalDate from,LocalDate until){
        var days=f.days().stream().filter(d->!d.date().isBefore(from)&&!d.date().isAfter(until)).toList();
        var severe=new ArrayList<LocalDate>();
        var rain=new ArrayList<LocalDate>();
        for(var d:days){
            int c=d.weatherCode()==null?-1:d.weatherCode();
            if(Set.of(65,67,75,82,86,95,96,99).contains(c)||d.high()>=40||d.low()<=-20) severe.add(d.date());
            if(c>=51&&c<=67||c>=80&&c<=82||c>=95||c<0&&d.rain()!=null&&d.rain()>=60) rain.add(d.date());
        }
        if(f.days().isEmpty())return Map.of("coverage","unavailable");
        return Map.of("forecastUntil",f.days().stream().map(d->d.date()).max(LocalDate::compareTo).orElseThrow(),
            "fetchedAtIso",java.time.Instant.ofEpochMilli(f.fetchedAt()),"source",f.source(),"fetchedAt",f.fetchedAt(),"timezone",f.timezone(),"days",days,
            "severe",severe,"rain",rain,"coverage",days.isEmpty()?"outside":days.size()==until.toEpochDay()-from.toEpochDay()+1?"full":"partial");
    }
}
