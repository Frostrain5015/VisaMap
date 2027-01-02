/** 用户行程分组实体（可选项，用于将多城行程归组） */
package tech.frostrain.api.travel;

import jakarta.validation.constraints.*;

public record Journey(
    @NotBlank @Size(max=80) String id,
    @NotBlank @Size(max=120) String name
) {}
