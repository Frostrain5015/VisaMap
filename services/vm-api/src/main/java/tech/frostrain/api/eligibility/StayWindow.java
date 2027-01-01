package tech.frostrain.api.eligibility;

import java.time.LocalDate;
import java.util.*;

/** Shared inclusive-date interval merging and rolling/anchored stay window math. */
final class StayWindow {
    record Interval(long start, long end) {}

    private StayWindow() {}

    static List<Interval> merge(List<Interval> raw) {
        if (raw.isEmpty()) return List.of();
        var sorted = new ArrayList<>(raw);
        sorted.sort(Comparator.comparingLong(Interval::start));
        var merged = new ArrayList<Interval>();
        for (var interval : sorted) {
            if (!merged.isEmpty() && interval.start <= merged.getLast().end + 1) {
                var last = merged.removeLast();
                merged.add(new Interval(last.start, Math.max(last.end, interval.end)));
            } else {
                merged.add(interval);
            }
        }
        return merged;
    }

    static LocalDate windowStart(String kind, int value, LocalDate on, LocalDate anchor) {
        return switch (kind) {
            case "rolling" -> on.minusDays(value - 1L);
            case "rolling-months" -> on.minusMonths(value).plusDays(1);
            case "calendar-year" -> on.withDayOfYear(1);
            default -> anchor == null || on.isBefore(anchor) || !on.isBefore(anchor.plusMonths(value))
                ? null : anchor;
        };
    }

    static long countDays(List<Interval> merged, LocalDate from, LocalDate on) {
        if (from == null) return 0;
        long fromDay = from.toEpochDay(), onDay = on.toEpochDay(), count = 0;
        for (var stay : merged) {
            if (stay.start > onDay) break;
            count += Math.max(0, Math.min(stay.end, onDay) - Math.max(stay.start, fromDay) + 1);
        }
        return count;
    }
}
