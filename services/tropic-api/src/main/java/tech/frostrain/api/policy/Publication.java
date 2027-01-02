/** 编译态入境政策包（policy-bundle.json）只读发布仓库 */
package tech.frostrain.api.policy;

import java.io.IOException;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tech.frostrain.api.eligibility.Engine;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public class Publication {
    public record QuotaSpec(String setId, int maxDays, String windowKind, int windowValue, List<String> members) {}

    private final Engine engine;
    private final JsonNode sources;
    private final JsonNode authorizationTypes;
    private final Map<String, JsonNode> authorizationTypeIndex;
    private final Map<String, QuotaSpec> quotaSpecs;
    private final Map<String, String> destinationToQuotaSet;
    private final String version;

    public Publication(@Value("${policy.file}") Path path, JsonMapper mapper) throws IOException, NoSuchAlgorithmException {
        byte[] bytes = java.nio.file.Files.readAllBytes(path);
        version = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        var bundle = mapper.readTree(bytes);
        engine = new Engine(bundle);
        sources = bundle.required("sources");
        authorizationTypes = bundle.required("authorizationTypes");
        var types = new LinkedHashMap<String, JsonNode>();
        for (var type : authorizationTypes) types.put(type.path("id").asString(), type);
        authorizationTypeIndex = Map.copyOf(types);

        var sets = new HashMap<String, List<String>>();
        for (var set : bundle.required("territorySets")) {
            var members = new ArrayList<String>();
            for (var m : set.path("members")) members.add(m.asString());
            sets.put(set.path("id").asString(), List.copyOf(members));
        }
        var specs = new LinkedHashMap<String, QuotaSpec>();
        var destMap = new HashMap<String, String>();
        for (var route : bundle.required("routes")) {
            collectQuotas(route.path("expression"), sets, specs);
        }
        for (var spec : specs.values()) {
            for (var member : spec.members()) {
                destMap.putIfAbsent(member, spec.setId());
            }
        }
        quotaSpecs = Map.copyOf(specs);
        destinationToQuotaSet = Map.copyOf(destMap);
    }

    private static void collectQuotas(JsonNode rule, Map<String, List<String>> sets, Map<String, QuotaSpec> specs) {
        if (rule == null || rule.isMissingNode() || rule.isNull()) return;
        String op = rule.path("op").asString("");
        if ("all".equals(op) || "any".equals(op)) {
            for (var child : rule.path("rules")) collectQuotas(child, sets, specs);
            return;
        }
        if ("not".equals(op)) {
            collectQuotas(rule.path("rule"), sets, specs);
            return;
        }
        if ("stay.quota".equals(op)) {
            String setId = rule.path("setId").asString("");
            if (setId.isEmpty() || specs.containsKey(setId)) return;
            var window = rule.path("window");
            String kind = window.path("kind").asString("rolling");
            int val = "rolling".equals(kind) ? window.path("days").asInt(180)
                : "calendar-year".equals(kind) ? 1 : window.path("months").asInt(12);
            specs.put(setId, new QuotaSpec(setId, rule.path("maxDays").asInt(90), kind, val,
                sets.getOrDefault(setId, List.of(setId))));
        }
    }

    public Engine engine() { return engine; }
    public String version() { return version; }
    public JsonNode authorizationType(String id) { return authorizationTypeIndex.get(id); }
    public Map<String, QuotaSpec> quotaSpecs() { return quotaSpecs; }
    public QuotaSpec quotaForDestination(String code) {
        String setId = destinationToQuotaSet.get(code);
        return setId == null ? null : quotaSpecs.get(setId);
    }
    public Map<String,JsonNode> references() {
        return Map.of("sources", sources, "authorizationTypes", authorizationTypes);
    }
}
