/** 用户手动勾选的入境条件确认记录实体 */
package tech.frostrain.api.eligibility;

import java.time.LocalDate;
import jakarta.validation.constraints.*;

/**
 * 用户手动确认的事实条目（用于补充规则引擎无法自动推断的条件，例如往返机票或特定资格声明）。
 */
public record Confirmation(@NotBlank @Size(max=128) String id,
    @NotBlank @Size(max=256) String code, @NotBlank @Size(max=256) String routeId,
    @Size(max=128) String travelerId, @Size(max=128) String documentId,
    @Size(max=128) String authorizationId, @NotNull LocalDate entryOn, @NotNull LocalDate exitOn,
    boolean value) {}
