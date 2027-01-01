package tech.frostrain.api.travel;

import jakarta.validation.constraints.*;

public record Journey(
    @NotBlank @Size(max=80) String id,
    @NotBlank @Size(max=120) String name
) {}
