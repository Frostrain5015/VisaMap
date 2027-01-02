/** 图集与简报 HTTP 接口控制器：提供世界底图、省市边界、矢量街道瓦片、天气与汇率端点 */
package tech.frostrain.api.web;

import java.io.IOException;
import java.time.Duration;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;
import tech.frostrain.api.briefing.Briefings;
import tech.frostrain.api.gateway.WorkerClients;
import tech.frostrain.api.places.Directory;
import tech.frostrain.api.policy.Publication;
import tech.frostrain.contracts.Messages.ExchangeRates;
import tech.frostrain.contracts.Messages.Forecast;

@RestController
@RequestMapping(value="/api/v2", produces="application/json")
public record AtlasController(Directory places, Briefings briefs, Publication policy, WorkerClients.Tiles tiles) {
    private static final MediaType MVT = MediaType.parseMediaType("application/vnd.mapbox-vector-tile");
    private static final CacheControl TILE_CACHE = CacheControl.maxAge(Duration.ofDays(7)).cachePrivate();

    @GetMapping("/atlas")
    Resource index() { return places.index(); }

    @GetMapping("/atlas/cn/provinces")
    ResponseEntity<Resource> cnProvinces() {
        return ResponseEntity.ok().cacheControl(TILE_CACHE).body(places.cnProvinces());
    }

    @GetMapping("/atlas/cn/cities")
    ResponseEntity<Resource> cnCities() {
        return ResponseEntity.ok().cacheControl(TILE_CACHE).body(places.cnCities());
    }

    @GetMapping("/atlas/{z}/{x}/{y}")
    byte[] tile(@PathVariable int z, @PathVariable int x, @PathVariable int y) throws IOException {
        return places.tile(z + "," + x + "," + y);
    }

    @GetMapping(value = "/tiles/{z}/{x}/{y}", produces = "application/vnd.mapbox-vector-tile")
    ResponseEntity<byte[]> streetTile(@PathVariable int z, @PathVariable int x, @PathVariable int y) {
        if (z < 7 || z > 14) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        int limit = 1 << z;
        if (x < 0 || x >= limit || y < 0 || y >= limit) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        try {
            byte[] data = tiles.get(z, x, y);
            if (data.length == 0) return ResponseEntity.noContent().cacheControl(TILE_CACHE).build();
            return ResponseEntity.ok().contentType(MVT).cacheControl(TILE_CACHE).body(data);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    @GetMapping("/policies")
    java.util.Map<String,tools.jackson.databind.JsonNode> policies() { return policy.references(); }

    @GetMapping("/briefings/{cityId}/weather")
    java.util.Map<String,Object> forecast(@PathVariable long cityId) {
        return tech.frostrain.api.briefing.TravelChecks.weather(briefs.weather(cityId),java.time.LocalDate.MIN,java.time.LocalDate.MAX);
    }

    @GetMapping("/briefings/rates")
    ResponseEntity<ExchangeRates> rates() {
        return ResponseEntity.ok()
            .cacheControl(CacheControl.maxAge(Duration.ofMinutes(30)).cachePrivate())
            .body(briefs.rates());
    }
}
