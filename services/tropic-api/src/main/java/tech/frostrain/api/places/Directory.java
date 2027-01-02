/** 图集静态地理资源加载器：提供世界底图、地名词典与中国省市边界 JSON */
package tech.frostrain.api.places;

import java.io.*;
import java.nio.file.Path;
import java.util.*;
import java.util.zip.ZipFile;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
public class Directory {
    public record Position(double latitude, double longitude) {}
    private final Map<Long, Position> cities = new HashMap<>();
    private final FileSystemResource index;
    private final FileSystemResource cnProvinces;
    private final FileSystemResource cnCities;
    private final ZipFile streets;

    public Directory(@Value("${atlas.path}") Path root, JsonMapper json) throws IOException {
        index = new FileSystemResource(root.resolve("directory.json"));
        cnProvinces = new FileSystemResource(root.resolve("cn-provinces.json"));
        cnCities = new FileSystemResource(root.resolve("cn-cities.json"));
        var gaz = json.readTree(index.getFile()).get("gaz");
        for (var country : gaz) for (var row : country) {
            cities.put(row.get(0).asLong(), new Position(row.get(4).asDouble(), row.get(3).asDouble()));
        }
        streets = new ZipFile(root.resolve("streets.zip").toFile());
    }

    public FileSystemResource index() {
        return index;
    }

    public FileSystemResource cnProvinces() {
        if (!cnProvinces.exists()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return cnProvinces;
    }

    public FileSystemResource cnCities() {
        if (!cnCities.exists()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return cnCities;
    }

    public Position get(long city) {
        var result = cities.get(city);
        if (result == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return result;
    }

    public byte[] tile(String key) throws IOException {
        var entry = streets.getEntry(key);
        if (entry == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        try (var stream = streets.getInputStream(entry)) {
            return stream.readAllBytes();
        }
    }

    @PreDestroy
    void close() throws IOException {
        streets.close();
    }
}
