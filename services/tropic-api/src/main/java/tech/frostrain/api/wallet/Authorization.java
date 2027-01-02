/** 用户已持有他国签证或入境许可实体 */
package tech.frostrain.api.wallet;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.*;
import java.time.LocalDate;

public record Authorization(
    @NotBlank @Size(max=80) String id,
    @NotBlank @Size(max=80) String typeId,
    @NotBlank @Size(max=80) String boundDocumentId,
    @Size(max=20) String issuerId,
    @NotNull LocalDate validFrom,
    @NotNull LocalDate validUntil,
    @Pattern(regexp="single|multiple") String entryAllowance,
    @Min(1) @Max(3650) Integer perEntryStayDays,
    @Size(max=120) String label,
    LocalDate issuedOn
) {
    @JsonIgnore @AssertTrue public boolean isOrdered() {
        return validFrom != null && validUntil != null && !validUntil.isBefore(validFrom);
    }
}
