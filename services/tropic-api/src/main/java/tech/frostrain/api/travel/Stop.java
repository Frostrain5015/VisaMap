/** 单城行程站点实体（计划中或已走过，绑定具体城市与起止日期） */
package tech.frostrain.api.travel;

import jakarta.validation.constraints.*;
import java.time.LocalDate;

public record Stop(@NotBlank @Size(max=80) String id,
    @NotNull @Pattern(regexp="[A-Z0-9_-]{2,12}") String code,
    @NotNull LocalDate start, @NotNull LocalDate end,
    @NotBlank @Size(max=180) String city, @Size(max=180) String en,
    @DecimalMin("-180") @DecimalMax("180") double lng,
    @DecimalMin("-90") @DecimalMax("90") double lat,
    @NotNull @Positive Long cityId, @Min(0) @Max(100) Integer poi,
    @Size(max=80) String entryId, @Size(max=80) String recorded,
    @Size(max=80) String doc, @Size(max=80) String tripId,
    @Min(0) @Max(90) Integer reminderDays) {}
