/** 滚动停留时间窗口（如 90/180 天）逐日峰值占用计算工具 */
package tech.frostrain.api.eligibility;

import java.time.LocalDate;
import java.util.*;

/**
 * 闭区间日期合并与滚动/锚定停留配额窗口计算工具类。
 * 所有日期区间均为两端包含（inclusive）的日历日，统一以 epochDay 表示。
 */
final class StayWindow {
    /** 闭区间停留时间段（start 与 end 均为包含当日的 epochDay）。 */
    record Interval(long start, long end) {}

    private StayWindow() {}

    /**
     * 合并重叠或首尾紧邻的停留区间（允许间隔为 1 天即相邻日合并，避免重复计日）。
     * 例如 [1, 5] 与 [6, 10] 会合并为 [1, 10]，保证后续窗口内计日严格去重。
     */
    static List<Interval> merge(List<Interval> raw) {
        if (raw.isEmpty()) return List.of();
        // 按起始日期升序排序，线性扫描合并
        var sorted = new ArrayList<>(raw);
        sorted.sort(Comparator.comparingLong(Interval::start));
        var merged = new ArrayList<Interval>();
        for (var interval : sorted) {
            // 若当前区间起点 <= 上一区间终点 + 1，则发生重叠或紧邻，扩展上一区间终点
            if (!merged.isEmpty() && interval.start <= merged.getLast().end + 1) {
                var last = merged.removeLast();
                merged.add(new Interval(last.start, Math.max(last.end, interval.end)));
            } else {
                merged.add(interval);
            }
        }
        return merged;
    }

    /**
     * 计算指定考核日（on）所对应的停留配额窗口起始日（含）。
     * 支持四种窗口模式：
     * - rolling：滚动 N 天窗口（如申根 180 天滚动窗口），起点为 on - (value - 1) 天。
     * - rolling-months：滚动 N 个月窗口，起点为 on 减 N 月再加 1 天。
     * - calendar-year：自然年窗口，起点为考核日所在年份的 1 月 1 日。
     * - 其他（anchored 锚定窗口）：以首次入境锚点 anchor 起算的连续 value 个月；
     *   若缺少锚点或考核日落在该周期之外则返回 null（表示无法判定）。
     */
    static LocalDate windowStart(String kind, int value, LocalDate on, LocalDate anchor) {
        return switch (kind) {
            case "rolling" -> on.minusDays(value - 1L);
            case "rolling-months" -> on.minusMonths(value).plusDays(1);
            case "calendar-year" -> on.withDayOfYear(1);
            default -> anchor == null || on.isBefore(anchor) || !on.isBefore(anchor.plusMonths(value))
                ? null : anchor;
        };
    }

    /**
     * 统计已合并且有序的停留区间集合中，落在 [from, on] 闭区间内的总停留天数。
     * 由于区间已排序且互不重叠，遇到起点晚于 on 的区间即可提前终止循环。
     */
    static long countDays(List<Interval> merged, LocalDate from, LocalDate on) {
        if (from == null) return 0;
        long fromDay = from.toEpochDay(), onDay = on.toEpochDay(), count = 0;
        for (var stay : merged) {
            if (stay.start > onDay) break;
            // 求当前停留区间与考核窗口 [fromDay, onDay] 的交集天数
            count += Math.max(0, Math.min(stay.end, onDay) - Math.max(stay.start, fromDay) + 1);
        }
        return count;
    }
}
