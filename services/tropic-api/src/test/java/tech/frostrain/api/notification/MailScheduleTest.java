package tech.frostrain.api.notification;

import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import tech.frostrain.api.briefing.TravelChecks;
import tech.frostrain.contracts.Messages.*;

/** 提前天数边界与预报覆盖范围的回归测试。 */
class MailScheduleTest {
    private final LocalDate today=LocalDate.of(2027,1,1);
    @Test void departureAndExpiry(){
        assertFalse(MailSchedule.due(today,today,null));
        assertFalse(MailSchedule.due(today,today,0));
        assertFalse(MailSchedule.due(today,today.minusDays(1),7));
        assertTrue(MailSchedule.due(today,today,3));
        assertTrue(MailSchedule.due(today,today.plusDays(3),3));
        assertFalse(MailSchedule.due(today,today.plusDays(4),3));
        assertTrue(MailSchedule.due(today,today.plusDays(180),180));
    }
    @Test void forecastOnlyUsesCoveredDays(){
        var forecast=new Forecast("test","Asia/Shanghai",0,List.of(
            new ForecastDay(today,28,20,90,95),
            new ForecastDay(today.plusDays(1),27,18,0,1)));
        var data=TravelChecks.weather(forecast,today,today.plusDays(2));
        assertEquals("partial",data.get("coverage"));
        assertEquals(List.of(today),data.get("severe"));
        assertEquals(List.of(today),data.get("rain"));
        assertEquals(List.of(),TravelChecks.weather(forecast,today.plusDays(1),today.plusDays(1)).get("severe"));
        assertEquals("outside",TravelChecks.weather(forecast,today.plusDays(2),today.plusDays(5)).get("coverage"));
    }
}
