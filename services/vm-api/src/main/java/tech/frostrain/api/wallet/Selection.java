package tech.frostrain.api.wallet;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDate;
import java.util.List;

public record Selection(
    @NotEmpty @Size(max=3) List<@NotNull @Pattern(regexp="passport-cn|passport-hk|permit") String> ids,
    @Size(max=3) java.util.Map<@Pattern(regexp="passport-cn|passport-hk|permit") String, @NotNull LocalDate> expires,
    boolean include, @Valid @NotNull Dates trip
) {
    public record Dates(@NotNull LocalDate startsOn, @NotNull LocalDate endsOn,
                        @NotNull @Pattern(regexp="tourism") String purpose) {
        @com.fasterxml.jackson.annotation.JsonIgnore @AssertTrue public boolean isOrdered() {
            return startsOn != null && endsOn != null && !endsOn.isBefore(startsOn);
        }
    }
}
