/** PMTiles v3 本地单文件矢量瓦片归档读取器（支持 Hilbert 空间索引与目录缓存） */
package tech.frostrain.collector;

import java.io.ByteArrayInputStream;
import java.io.Closeable;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.FileChannel;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/**
 * Lock-free, read-only PMTiles v3 reader backed by FileChannel positional reads (pread).
 * Zero external dependencies; safe for concurrent Java 21 virtual threads.
 */
final class PmTilesArchive implements Closeable {
    private static final int HEADER_SIZE = 127;
    private static final int COMPRESSION_GZIP = 2;

    record Entry(long tileId, long offset, int length, int runLength) {}

    private final Path path;
    private final FileChannel channel;
    private final long leafDirsOffset;
    private final long tileDataOffset;
    private final int internalCompression;
    private final int tileCompression;
    private final int minZoom;
    private final int maxZoom;
    private final double minLon;
    private final double minLat;
    private final double maxLon;
    private final double maxLat;
    private final Entry[] rootDir;
    private final Map<Long, Entry[]> leafCache;

    PmTilesArchive(Path path) throws IOException {
        this.path = path;
        this.channel = FileChannel.open(path, StandardOpenOption.READ);
        try {
            byte[] hdr = readExact(0, HEADER_SIZE);
            if (!(hdr[0] == 'P' && hdr[1] == 'M' && hdr[2] == 'T' && hdr[3] == 'i'
                    && hdr[4] == 'l' && hdr[5] == 'e' && hdr[6] == 's' && hdr[7] == 3)) {
                throw new IOException("Not a PMTiles v3 archive: " + path);
            }
            ByteBuffer bb = ByteBuffer.wrap(hdr).order(ByteOrder.LITTLE_ENDIAN);
            long rootDirOffset = bb.getLong(8);
            long rootDirLength = bb.getLong(16);
            this.leafDirsOffset = bb.getLong(40);
            this.tileDataOffset = bb.getLong(56);
            this.internalCompression = Byte.toUnsignedInt(hdr[97]);
            this.tileCompression = Byte.toUnsignedInt(hdr[98]);
            this.minZoom = Byte.toUnsignedInt(hdr[100]);
            this.maxZoom = Byte.toUnsignedInt(hdr[101]);
            this.minLon = bb.getInt(102) / 1e7;
            this.minLat = bb.getInt(106) / 1e7;
            this.maxLon = bb.getInt(110) / 1e7;
            this.maxLat = bb.getInt(114) / 1e7;
            this.rootDir = parseDirectory(readExact(rootDirOffset, (int) rootDirLength));
            this.leafCache = Collections.synchronizedMap(new LinkedHashMap<>(64, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<Long, Entry[]> eldest) {
                    return size() > 128;
                }
            });
        } catch (IOException | RuntimeException e) {
            this.channel.close();
            throw e;
        }
    }

    String describe() {
        return String.format("%s (z%d..%d, bbox=[%.2f,%.2f,%.2f,%.2f])",
            path.getFileName(), minZoom, maxZoom, minLon, minLat, maxLon, maxLat);
    }

    boolean mightContain(int z, int x, int y) {
        if (z < minZoom || z > maxZoom) return false;
        double n = 1 << z;
        double tileWest = x / n * 360.0 - 180.0;
        double tileEast = (x + 1) / n * 360.0 - 180.0;
        if (tileEast < minLon || tileWest > maxLon) return false;
        double tileNorth = Math.toDegrees(Math.atan(Math.sinh(Math.PI * (1.0 - 2.0 * y / n))));
        double tileSouth = Math.toDegrees(Math.atan(Math.sinh(Math.PI * (1.0 - 2.0 * (y + 1) / n))));
        return !(tileNorth < minLat || tileSouth > maxLat);
    }

    /** Returns raw uncompressed MVT bytes if present in this archive, or null if absent. */
    byte[] getTile(int z, int x, int y) throws IOException {
        if (!mightContain(z, x, y)) return null;
        long tileId = zxyToTileId(z, x, y);
        Entry[] dir = rootDir;
        for (int depth = 0; depth <= 3; depth++) {
            Entry hit = findEntry(dir, tileId);
            if (hit == null) return null;
            if (hit.runLength > 0) {
                if (hit.length == 0) return new byte[0];
                byte[] raw = readExact(tileDataOffset + hit.offset, hit.length);
                return decompress(raw, tileCompression);
            }
            long leafOffset = leafDirsOffset + hit.offset;
            int leafLength = hit.length;
            Entry[] cached = leafCache.get(leafOffset);
            if (cached == null) {
                cached = parseDirectory(readExact(leafOffset, leafLength));
                leafCache.put(leafOffset, cached);
            }
            dir = cached;
        }
        return null;
    }

    private byte[] readExact(long pos, int len) throws IOException {
        byte[] buf = new byte[len];
        ByteBuffer bb = ByteBuffer.wrap(buf);
        long cur = pos;
        while (bb.hasRemaining()) {
            int n = channel.read(bb, cur);
            if (n < 0) throw new IOException("Unexpected EOF in PMTiles at " + cur);
            cur += n;
        }
        return buf;
    }

    private byte[] decompress(byte[] raw, int compression) throws IOException {
        if (raw.length == 0) return raw;
        if (compression == COMPRESSION_GZIP
                || (raw.length >= 2 && raw[0] == (byte) 0x1f && raw[1] == (byte) 0x8b)) {
            try (var in = new GZIPInputStream(new ByteArrayInputStream(raw))) {
                return in.readAllBytes();
            }
        }
        return raw;
    }

    private Entry[] parseDirectory(byte[] compressed) throws IOException {
        byte[] data = decompress(compressed, internalCompression);
        VarintReader r = new VarintReader(data);
        int count = (int) r.next();
        long[] ids = new long[count];
        int[] runs = new int[count];
        int[] lens = new int[count];
        long[] offs = new long[count];
        long lastId = 0;
        for (int i = 0; i < count; i++) {
            lastId += r.next();
            ids[i] = lastId;
        }
        for (int i = 0; i < count; i++) runs[i] = (int) r.next();
        for (int i = 0; i < count; i++) lens[i] = (int) r.next();
        for (int i = 0; i < count; i++) {
            long v = r.next();
            if (v == 0 && i > 0) {
                offs[i] = offs[i - 1] + lens[i - 1];
            } else {
                offs[i] = v - 1;
            }
        }
        Entry[] entries = new Entry[count];
        for (int i = 0; i < count; i++) {
            entries[i] = new Entry(ids[i], offs[i], lens[i], runs[i]);
        }
        return entries;
    }

    private static Entry findEntry(Entry[] entries, long tileId) {
        int m = 0;
        int n = entries.length - 1;
        while (m <= n) {
            int k = (n + m) >>> 1;
            long cmp = tileId - entries[k].tileId;
            if (cmp > 0) m = k + 1;
            else if (cmp < 0) n = k - 1;
            else return entries[k];
        }
        if (n >= 0) {
            Entry e = entries[n];
            if (e.runLength == 0 || tileId - e.tileId < e.runLength) return e;
        }
        return null;
    }

    static long zxyToTileId(int z, int x, int y) {
        if (z == 0) return 0;
        long baseId = ((1L << (2 * z)) - 1L) / 3L;
        long n = 1L << z;
        long rx, ry, d = 0;
        long tx = x, ty = y;
        for (long s = n >>> 1; s > 0; s >>>= 1) {
            rx = (tx & s) > 0 ? 1 : 0;
            ry = (ty & s) > 0 ? 1 : 0;
            d += s * s * ((3 * rx) ^ ry);
            if (ry == 0) {
                if (rx == 1) {
                    tx = n - 1 - tx;
                    ty = n - 1 - ty;
                }
                long tmp = tx;
                tx = ty;
                ty = tmp;
            }
        }
        return baseId + d;
    }

    private static final class VarintReader {
        private final byte[] data;
        private int pos;

        VarintReader(byte[] data) {
            this.data = data;
        }

        long next() throws IOException {
            long result = 0;
            int shift = 0;
            while (pos < data.length) {
                int b = data[pos++] & 0xff;
                result |= (long) (b & 0x7f) << shift;
                if ((b & 0x80) == 0) return result;
                shift += 7;
                if (shift >= 64) throw new IOException("Varint overflow in PMTiles");
            }
            throw new IOException("Truncated varint in PMTiles");
        }
    }

    @Override
    public void close() throws IOException {
        channel.close();
    }
}
