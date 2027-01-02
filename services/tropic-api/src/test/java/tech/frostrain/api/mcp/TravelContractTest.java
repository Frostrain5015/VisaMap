package tech.frostrain.api.mcp;

import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import tech.frostrain.api.briefing.TravelChecks;
import tech.frostrain.contracts.Messages.*;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class TravelContractTest {
    private final JsonMapper json=JsonMapper.builder().build();

    @Test void currenciesRemainInOriginalBase(){
        var data=new ExchangeRates("CNY","test",1000L,Map.of("HKD",1.1,"MOP",1.12,"NZD",0.25));
        var filtered=TravelTools.rates(data,json.readTree("{\"symbols\":[\"HKD\",\"MOP\"]}"));
        assertEquals("CNY",filtered.get("base"));
        assertEquals(Map.of("HKD",1.1,"MOP",1.12),filtered.get("rates"));
        assertEquals(data.rates(),TravelTools.rates(data,json.readTree("{\"all\":true}")).get("rates"));
        assertEquals(filtered.get("rates"),TravelTools.rates(data,json.readTree("{}")).get("rates"));
        assertThrows(IllegalArgumentException.class,()->TravelTools.rates(data,json.readTree("{\"all\":true,\"symbols\":[\"HKD\"]}")));
    }

    @Test void coverageEndsAtLastPublishedDay(){
        var date=LocalDate.of(2027,1,2);
        var forecast=new Forecast("test","Asia/Shanghai",1000L,List.of(new ForecastDay(date,20,12,0,1)));
        var outside=TravelChecks.weather(forecast,date.plusDays(1),date.plusDays(2));
        assertEquals("outside",outside.get("coverage"));
        assertEquals(date,outside.get("forecastUntil"));
        assertEquals("partial",TravelChecks.weather(forecast,date,date.plusDays(1)).get("coverage"));
    }
}
