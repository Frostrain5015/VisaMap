/** 用户当前勾选的出入境证件与有效期配置实体 */
package tech.frostrain.api.wallet;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.List;

public record Selection(
    @NotEmpty @Size(max=5) List<@NotNull @Pattern(regexp="id-cn|passport-cn|permit|permit-tw|passport-hk") String> ids,
    @Size(max=5) java.util.Map<@Pattern(regexp="id-cn|passport-cn|permit|permit-tw|passport-hk") String, @NotNull LocalDate> expires,
    boolean include, @Valid @NotNull Dates trip
) {
    public record Dates(@NotNull LocalDate startsOn, @NotNull LocalDate endsOn,
                        @NotNull @Pattern(regexp="tourism") String purpose) {
        @com.fasterxml.jackson.annotation.JsonIgnore @AssertTrue public boolean isOrdered() {
            return startsOn != null && endsOn != null && !endsOn.isBefore(startsOn);
        }
    }
}
