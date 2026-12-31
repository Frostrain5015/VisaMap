package tech.frostrain.api.web;

import java.io.IOException;
import org.springframework.core.io.Resource;
import org.springframework.web.bind.annotation.*;
import tech.frostrain.api.places.Directory;
import tech.frostrain.api.briefing.Briefings;
import tech.frostrain.api.policy.Publication;
import tech.frostrain.contracts.Messages.Forecast;

@RestController
@RequestMapping(value="/api/v2", produces="application/json")
public record AtlasController(Directory places, Briefings briefs, Publication policy) {
    @GetMapping("/atlas")
    Resource index() { return places.index(); }

    @GetMapping("/atlas/{z}/{x}/{y}")
    byte[] tile(@PathVariable int z, @PathVariable int x, @PathVariable int y) throws IOException {
        return places.tile(z + "," + x + "," + y);
    }

    @GetMapping("/policies")
    java.util.Map<String,tools.jackson.databind.JsonNode> policies() { return policy.references(); }

    @GetMapping("/briefings/{cityId}/weather")
    Forecast forecast(@PathVariable long cityId) {
        return briefs.weather(cityId);
    }
}
