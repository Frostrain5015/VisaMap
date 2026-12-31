package tech.frostrain.contracts;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public final class Messages {
    private Messages() {}

    public record ForecastDay(LocalDate date, double high, double low, Integer rain, Integer weatherCode) {}
    public record Forecast(String source, String timezone, long fetchedAt, List<ForecastDay> days) {}
    public record Reminder(UUID eventId, String owner, long revision, LocalDate departure) {}
    public record Inbox(LocalDate departure, boolean due) {}
}
