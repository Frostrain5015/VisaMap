package tech.frostrain.api.briefing;

import org.springframework.stereotype.Service;
import tech.frostrain.api.places.Directory;
import tech.frostrain.api.gateway.WorkerClients.Weather;
import tech.frostrain.contracts.Messages.Forecast;

@Service
public record Briefings(Directory places, Weather forecasts) {
    public Forecast weather(long cityId) {
        var point = places.get(cityId);
        return forecasts.at(point.latitude(), point.longitude());
    }
}
