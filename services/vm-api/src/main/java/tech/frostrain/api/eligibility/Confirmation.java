package tech.frostrain.api.eligibility;

import java.time.LocalDate;
import jakarta.validation.constraints.*;

public record Confirmation(@NotBlank @Size(max=128) String id,
    @NotBlank @Size(max=256) String code, @NotBlank @Size(max=256) String routeId,
    @Size(max=128) String travelerId, @Size(max=128) String documentId,
    @Size(max=128) String authorizationId, @NotNull LocalDate entryOn, @NotNull LocalDate exitOn,
    boolean value) {}
