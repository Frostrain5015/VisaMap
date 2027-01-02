/** PMTiles v3 归档读取器单元测试 */
package tech.frostrain.collector;

import static org.junit.jupiter.api.Assertions.*;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.zip.GZIPOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class PmTilesArchiveTest {
    @Test
    void hilbertTileIdMatchesSpec() {
        assertEquals(0L, PmTilesArchive.zxyToTileId(0, 0, 0));
        assertEquals(1L, PmTilesArchive.zxyToTileId(1, 0, 0));
        assertEquals(2L, PmTilesArchive.zxyToTileId(1, 0, 1));
        assertEquals(3L, PmTilesArchive.zxyToTileId(1, 1, 1));
        assertEquals(4L, PmTilesArchive.zxyToTileId(1, 1, 0));
    }

    @Test
    void readsGzippedTileAndFiltersByZoomAndBbox(@TempDir Path dir) throws IOException {
        byte[] payload = "mock-mvt-bytes".getBytes();
        byte[] gzippedPayload = gzip(payload);
        long tileId = PmTilesArchive.zxyToTileId(12, 3638, 1612);

        ByteArrayOutputStream rawDir = new ByteArrayOutputStream();
        writeVarint(rawDir, 1);
        writeVarint(rawDir, tileId);
        writeVarint(rawDir, 1);
        writeVarint(rawDir, gzippedPayload.length);
        writeVarint(rawDir, 1); // offset = 1 - 1 = 0
        byte[] gzDir = gzip(rawDir.toByteArray());

        long rootOff = 127;
        long tileOff = rootOff + gzDir.length;
        ByteBuffer hdr = ByteBuffer.allocate(127).order(ByteOrder.LITTLE_ENDIAN);
        hdr.put("PMTiles".getBytes());
        hdr.put((byte) 3);
        hdr.putLong(8, rootOff);
        hdr.putLong(16, gzDir.length);
        hdr.putLong(56, tileOff);
        hdr.putLong(64, gzippedPayload.length);
        hdr.put(97, (byte) 2); // internal gzip
        hdr.put(98, (byte) 2); // tile gzip
        hdr.put(99, (byte) 1); // MVT
        hdr.put(100, (byte) 8); // minZoom
        hdr.put(101, (byte) 14); // maxZoom
        hdr.putInt(102, (int) (138.0 * 1e7)); // minLon
        hdr.putInt(106, (int) (34.0 * 1e7)); // minLat
        hdr.putInt(110, (int) (141.0 * 1e7)); // maxLon
        hdr.putInt(114, (int) (37.0 * 1e7)); // maxLat

        Path file = dir.resolve("test.pmtiles");
        ByteArrayOutputStream full = new ByteArrayOutputStream();
        full.write(hdr.array());
        full.write(gzDir);
        full.write(gzippedPayload);
        Files.write(file, full.toByteArray());

        try (PmTilesArchive archive = new PmTilesArchive(file)) {
            assertArrayEquals(payload, archive.getTile(12, 3638, 1612));
            assertNull(archive.getTile(12, 100, 100)); // outside Tokyo bbox
            assertNull(archive.getTile(7, 113, 50)); // below minZoom
        }
    }

    private static byte[] gzip(byte[] input) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (GZIPOutputStream gz = new GZIPOutputStream(out)) {
            gz.write(input);
        }
        return out.toByteArray();
    }

    private static void writeVarint(ByteArrayOutputStream out, long value) {
        long v = value;
        while ((v & ~0x7fL) != 0) {
            out.write((int) ((v & 0x7f) | 0x80));
            v >>>= 7;
        }
        out.write((int) v);
    }
}
