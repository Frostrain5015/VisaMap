package tech.frostrain.api.policy;

import java.io.IOException;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tech.frostrain.api.eligibility.Engine;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public class Publication {
    private final Engine engine;
    private final JsonNode sources;
    private final String version;

    public Publication(@Value("${policy.file}") Path path, JsonMapper mapper) throws IOException, NoSuchAlgorithmException {
        byte[] bytes = java.nio.file.Files.readAllBytes(path);
        version = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        var bundle = mapper.readTree(bytes);
        engine = new Engine(bundle);
        sources = bundle.required("sources");
    }

    public Engine engine() { return engine; }
    public String version() { return version; }
    public Map<String,JsonNode> references() { return Map.of("sources",sources); }
}
