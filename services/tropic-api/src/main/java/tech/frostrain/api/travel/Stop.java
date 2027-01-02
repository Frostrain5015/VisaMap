/** 单城行程站点实体（计划中或已走过，绑定具体城市、起止日期及可选的城市内游玩景点序列） */
package tech.frostrain.api.travel;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.List;

public record Stop(
    @NotBlank @Size(max=80) String id,
    @NotNull @Pattern(regexp="[A-Z0-9_-]{2,12}") String code,
    @NotNull LocalDate start,
    @NotNull LocalDate end,
    @NotBlank @Size(max=180) String city,
    @Size(max=180) String en,
    @DecimalMin("-180") @DecimalMax("180") double lng,
    @DecimalMin("-90") @DecimalMax("90") double lat,
    @NotNull @Positive Long cityId,
    @Min(0) @Max(500) Integer poi,
    @Size(max=80) String entryId,
    @Size(max=80) String recorded,
    @Size(max=80) String doc,
    @Size(max=80) String tripId,
    @Min(0) @Max(90) Integer reminderDays,
    @Size(max=80) List<@Valid @NotNull SpotItem> spots
) {
    /** 城市站点下挂靠的具体游玩景点或地图自定义点位（无需绑定时间，按列表顺序表征游玩次序）。 */
    public record SpotItem(
        @NotBlank @Size(max=80) String id,
        @NotBlank @Size(max=180) String name,
        @DecimalMin("-180") @DecimalMax("180") double lng,
        @DecimalMin("-90") @DecimalMax("90") double lat,
        @Min(0) @Max(500) Integer poi,
        Boolean custom
    ) {}

    public Stop(
        String id, String code, LocalDate start, LocalDate end,
        String city, String en, double lng, double lat,
        Long cityId, Integer poi, String entryId, String recorded,
        String doc, String tripId, Integer reminderDays
    ) {
        this(id, code, start, end, city, en, lng, lat, cityId, poi, entryId, recorded, doc, tripId, reminderDays, null);
    }
}
