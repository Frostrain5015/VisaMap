/** Java 与 TypeScript 资格评估引擎一致性对拍测试 */
package tech.frostrain.api.eligibility;

import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import static org.junit.jupiter.api.Assertions.*;

class EngineParityTest {
    private static List<String> strings(JsonNode array) {
        return array.valueStream().map(JsonNode::asString).toList();
    }

    @Test void matchesTypeScript() throws Exception {
        var root = Path.of("../..").toAbsolutePath().normalize();
        var json = JsonMapper.builder().build();
        var bundle = json.readTree(root.resolve("data/runtime/policy-bundle.json").toFile());
        var engine = new Engine(bundle);
        Engine scoped = null;
        var process = new ProcessBuilder("node","--import","tsx","scripts/eligibility-reference.mjs")
            .directory(root.toFile()).redirectError(ProcessBuilder.Redirect.INHERIT).start();
        int scenarios=0, places=0, paths=0;
        try (var reader = process.inputReader(java.nio.charset.StandardCharsets.UTF_8)) {
            for (String line; (line=reader.readLine())!=null;) {
                var scenario = json.readTree(line);
                if (scenario.has("order")) {
                    var indexed = new java.util.HashMap<String,JsonNode>();
                    for (var route : bundle.get("routes")) indexed.put(Rules.id(route),route);
                    var sorted = (tools.jackson.databind.node.ObjectNode)bundle.deepCopy();
                    var routes = sorted.putArray("routes");
                    for (String id : strings(scenario.get("order"))) routes.add(indexed.get(id));
                    scoped = new Engine(sorted);
                    continue;
                }
                if (scenario.has("extra")) {
                    ((ArrayNode)bundle.get("routes")).add(scenario.get("extra"));
                    engine = new Engine(bundle);
                    continue;
                }
                scenarios++;
                var results = (scenario.get("mode").asString().equals("MAP") ? engine : scoped).evaluate(scenario.get("archive"),strings(scenario.get("targets")),
                    strings(scenario.get("ids")),Engine.Mode.valueOf(scenario.get("mode").asString()),
                    LocalDate.parse(scenario.get("today").asString()));
                assertEquals(scenario.get("expected").size(),results.size());
                int i=0;
                for (var row : results) {
                    var expected = scenario.get("expected").get(i++);
                    assertEquals(expected,json.readTree(json.writeValueAsBytes(row)), "Scenario "+scenarios+" "+row.destinationId());
                    places++;
                    paths+=row.paths().size();
                }
            }
            assertEquals(0,process.waitFor());
        } finally { process.destroyForcibly(); }
        assertTrue(scenarios>=9);
        System.out.printf("Parity: %d scenarios, %d destination results, %d full paths%n",scenarios,places,paths);
    }
}
