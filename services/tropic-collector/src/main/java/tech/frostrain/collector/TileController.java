/** 矢量街道瓦片分发控制器：优先命中本地 PMTiles 归档，其次命中磁盘缓存与多源上游回源（含并发合并与陈旧兜底） */
package tech.frostrain.collector;

import jakarta.annotation.PreDestroy;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
class TileController {
    private static final Logger log = LoggerFactory.getLogger(TileController.class);
    private static final MediaType MVT = MediaType.parseMediaType("application/vnd.mapbox-vector-tile");
    private static final int MIN_ZOOM = 7;
    private static final int MAX_ZOOM = 14;
    private static final int MAX_TILE_BYTES = 4 * 1024 * 1024;

    private final List<String> upstreams;
    private final Path pmtilesDir;
    private final Path cacheDir;
    private final long ttlMillis;
    private final long maxBytes;
    private final HttpClient http;
    private final ObjectMapper json;
    private final ConcurrentHashMap<String, String> resolvedTileJson = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CompletableFuture<byte[]>> inflight = new ConcurrentHashMap<>();
    private final ExecutorService fetchPool = Executors.newVirtualThreadPerTaskExecutor();
    private final Map<Path, Long> loadedMtimes = new HashMap<>();
    private final Map<Path, PmTilesArchive> loadedArchives = new HashMap<>();
    private volatile List<PmTilesArchive> archives = List.of();

    TileController(
            @Value("${tiles.upstreams}") String upstreams,
            @Value("${tiles.pmtiles-dir}") Path pmtilesDir,
            @Value("${tiles.cache-dir}") Path cacheDir,
            @Value("${tiles.ttl}") Duration ttl,
            @Value("${tiles.max-bytes}") long maxBytes,
            @Value("${tiles.proxy:}") String proxyUrl,
            ObjectMapper json) {
        this.upstreams = Arrays.stream(upstreams.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .toList();
        this.pmtilesDir = pmtilesDir;
        this.cacheDir = cacheDir;
        this.ttlMillis = ttl.toMillis();
        this.maxBytes = maxBytes;
        this.json = json;
        var builder = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(4))
            .followRedirects(HttpClient.Redirect.NORMAL);
        if (proxyUrl != null && !proxyUrl.isBlank()) {
            URI proxy = URI.create(proxyUrl.trim());
            int port = proxy.getPort() > 0 ? proxy.getPort() : ("https".equals(proxy.getScheme()) ? 443 : 80);
            builder.proxy(ProxySelector.of(new InetSocketAddress(proxy.getHost(), port)));
        }
        this.http = builder.build();
        reloadArchives();
    }

    @Scheduled(fixedDelay = 60000, initialDelay = 60000)
    synchronized void reloadArchives() {
        if (!Files.isDirectory(pmtilesDir)) {
            if (!archives.isEmpty()) {
                archives = List.of();
                closeAll(loadedArchives.values());
                loadedArchives.clear();
                loadedMtimes.clear();
            }
            return;
        }
        try (var stream = Files.list(pmtilesDir)) {
            List<Path> files = stream
                .filter(Files::isRegularFile)
                .filter(p -> p.getFileName().toString().endsWith(".pmtiles"))
                .sorted(Comparator.comparing(p -> p.getFileName().toString()))
                .toList();
            boolean changed = files.size() != loadedArchives.size();
            for (Path p : files) {
                long mtime = Files.getLastModifiedTime(p).toMillis();
                if (!Long.valueOf(mtime).equals(loadedMtimes.get(p))) {
                    changed = true;
                    break;
                }
            }
            if (!changed) return;
            Map<Path, PmTilesArchive> nextMap = new HashMap<>();
            Map<Path, Long> nextMtimes = new HashMap<>();
            List<PmTilesArchive> ordered = new ArrayList<>();
            for (Path p : files) {
                long mtime = Files.getLastModifiedTime(p).toMillis();
                PmTilesArchive existing = loadedArchives.get(p);
                if (existing != null && Long.valueOf(mtime).equals(loadedMtimes.get(p))) {
                    nextMap.put(p, existing);
                    nextMtimes.put(p, mtime);
                    ordered.add(existing);
                } else {
                    try {
                        PmTilesArchive opened = new PmTilesArchive(p);
                        nextMap.put(p, opened);
                        nextMtimes.put(p, mtime);
                        ordered.add(opened);
                        log.info("Loaded PMTiles archive {}", opened.describe());
                    } catch (IOException e) {
                        log.warn("Skipped invalid PMTiles {}: {}", p.getFileName(), e.getMessage());
                    }
                }
            }
            List<PmTilesArchive> toClose = new ArrayList<>();
            for (var entry : loadedArchives.entrySet()) {
                if (nextMap.get(entry.getKey()) != entry.getValue()) {
                    toClose.add(entry.getValue());
                }
            }
            archives = List.copyOf(ordered);
            loadedArchives.clear();
            loadedArchives.putAll(nextMap);
            loadedMtimes.clear();
            loadedMtimes.putAll(nextMtimes);
            closeAll(toClose);
        } catch (IOException e) {
            log.debug("PMTiles directory scan skipped: {}", e.getMessage());
        }
    }

    @PreDestroy
    synchronized void shutdown() {
        archives = List.of();
        closeAll(loadedArchives.values());
        loadedArchives.clear();
        loadedMtimes.clear();
        fetchPool.shutdown();
    }

    private static void closeAll(Iterable<PmTilesArchive> items) {
        for (PmTilesArchive a : items) {
            try {
                a.close();
            } catch (IOException ignored) {
            }
        }
    }

    @GetMapping("/internal/v1/tiles/{z}/{x}/{y}")
    ResponseEntity<byte[]> tile(@PathVariable int z, @PathVariable int x, @PathVariable int y) {
        if (z < MIN_ZOOM || z > MAX_ZOOM) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        int limit = 1 << z;
        if (x < 0 || x >= limit || y < 0 || y >= limit) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);

        for (PmTilesArchive archive : archives) {
            try {
                byte[] local = archive.getTile(z, x, y);
                if (local != null) return response(local);
            } catch (IOException e) {
                log.debug("PMTiles read failed for {}/{}/{}: {}", z, x, y, e.getMessage());
            }
        }

        Path cached = cacheFile(z, x, y);
        byte[] fresh = readIfFresh(cached);
        if (fresh != null) return response(fresh);

        String key = z + "/" + x + "/" + y;
        CompletableFuture<byte[]> future = inflight.computeIfAbsent(key, k -> CompletableFuture.supplyAsync(() -> {
            try {
                byte[] loaded = fetchFromUpstreams(z, x, y);
                writeCache(cached, loaded);
                return loaded;
            } finally {
                inflight.remove(k);
            }
        }, fetchPool));
        try {
            return response(future.join());
        } catch (CompletionException e) {
            byte[] stale = readRaw(cached);
            if (stale != null) return response(stale);
            log.warn("All tile upstreams failed for {}/{}/{}: {}", z, x, y,
                e.getCause() != null ? e.getCause().getMessage() : e.getMessage());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    private ResponseEntity<byte[]> response(byte[] body) {
        if (body.length == 0) return ResponseEntity.noContent().build();
        return ResponseEntity.ok().contentType(MVT).body(body);
    }

    private byte[] fetchFromUpstreams(int z, int x, int y) {
        RuntimeException last = null;
        for (String upstream : upstreams) {
            try {
                String template = upstream.contains("{z}") ? upstream : resolveTileJson(upstream);
                String target = template
                    .replace("{z}", String.valueOf(z))
                    .replace("{x}", String.valueOf(x))
                    .replace("{y}", String.valueOf(y));
                HttpRequest req = HttpRequest.newBuilder(URI.create(target))
                    .timeout(Duration.ofSeconds(8))
                    .header("User-Agent", "Tropic-Atlas/1.0")
                    .header("Accept", "application/vnd.mapbox-vector-tile, application/x-protobuf, */*")
                    .header("Accept-Encoding", "gzip")
                    .GET()
                    .build();
                HttpResponse<byte[]> res = http.send(req, HttpResponse.BodyHandlers.ofByteArray());
                int code = res.statusCode();
                if (code == 204) return new byte[0];
                if (code == 404 && !upstream.contains("{z}")) {
                    resolvedTileJson.remove(upstream);
                    continue;
                }
                if (code != 200) {
                    last = new IllegalStateException("HTTP " + code + " from " + upstream);
                    continue;
                }
                byte[] bytes = maybeGunzip(res.body());
                if (bytes.length > MAX_TILE_BYTES) {
                    last = new IllegalStateException("Tile exceeds size limit");
                    continue;
                }
                return bytes;
            } catch (Exception e) {
                if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                last = e instanceof RuntimeException re ? re : new RuntimeException(e);
            }
        }
        throw last != null ? last : new IllegalStateException("No tile upstream configured");
    }

    private String resolveTileJson(String url) throws IOException, InterruptedException {
        String existing = resolvedTileJson.get(url);
        if (existing != null) return existing;
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
            .timeout(Duration.ofSeconds(6))
            .header("User-Agent", "Tropic-Atlas/1.0")
            .GET()
            .build();
        HttpResponse<byte[]> res = http.send(req, HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() != 200) throw new IOException("TileJSON HTTP " + res.statusCode());
        JsonNode meta = json.readTree(maybeGunzip(res.body()));
        JsonNode tiles = meta.path("tiles");
        if (!tiles.isArray() || tiles.isEmpty()) throw new IOException("Invalid TileJSON");
        String resolved = tiles.get(0).asString("");
        if (!(resolved.startsWith("https://") || resolved.startsWith("http://")) || !resolved.contains("{z}/{x}/{y}")) {
            throw new IOException("Invalid TileJSON template");
        }
        resolvedTileJson.put(url, resolved);
        return resolved;
    }

    private static byte[] maybeGunzip(byte[] raw) throws IOException {
        if (raw == null || raw.length == 0) return new byte[0];
        if (raw.length >= 2 && raw[0] == (byte) 0x1f && raw[1] == (byte) 0x8b) {
            try (var in = new GZIPInputStream(new ByteArrayInputStream(raw))) {
                return in.readAllBytes();
            }
        }
        return raw;
    }

    private Path cacheFile(int z, int x, int y) {
        return cacheDir.resolve(String.valueOf(z)).resolve(String.valueOf(x)).resolve(y + ".mvt");
    }

    private byte[] readIfFresh(Path file) {
        try {
            if (!Files.isRegularFile(file)) return null;
            long age = System.currentTimeMillis() - Files.getLastModifiedTime(file).toMillis();
            if (age > ttlMillis) return null;
            return Files.readAllBytes(file);
        } catch (IOException e) {
            return null;
        }
    }

    private byte[] readRaw(Path file) {
        try {
            return Files.isRegularFile(file) ? Files.readAllBytes(file) : null;
        } catch (IOException e) {
            return null;
        }
    }

    private void writeCache(Path file, byte[] data) {
        try {
            Path parent = file.getParent();
            if (parent != null) Files.createDirectories(parent);
            Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
            Files.write(tmp, data);
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            try {
                Files.write(file, data);
            } catch (IOException ignored) {
                log.debug("Unable to persist tile cache {}: {}", file, e.getMessage());
            }
        }
    }

    @Scheduled(fixedDelay = 3600000, initialDelay = 300000)
    void pruneDiskCache() {
        if (!Files.isDirectory(cacheDir)) return;
        try (var stream = Files.walk(cacheDir)) {
            List<Path> files = stream.filter(Files::isRegularFile).toList();
            long total = 0;
            for (Path p : files) total += Files.size(p);
            if (total <= maxBytes) return;
            long target = (long) (maxBytes * 0.8);
            List<Path> oldestFirst = files.stream()
                .sorted(Comparator.comparingLong(p -> {
                    try {
                        return Files.getLastModifiedTime(p).toMillis();
                    } catch (IOException e) {
                        return 0L;
                    }
                }))
                .toList();
            for (Path p : oldestFirst) {
                if (total <= target) break;
                long size = Files.size(p);
                if (Files.deleteIfExists(p)) total -= size;
            }
        } catch (IOException e) {
            log.debug("Tile cache prune skipped: {}", e.getMessage());
        }
    }
}
