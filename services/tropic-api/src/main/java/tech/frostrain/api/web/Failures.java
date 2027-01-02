/** 全局 REST 异常与错误状态码映射处理器 */
package tech.frostrain.api.web;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClientException;

@RestControllerAdvice
class Failures {
    @ExceptionHandler(RestClientException.class)
    @ResponseStatus(HttpStatus.SERVICE_UNAVAILABLE)
    void serviceUnavailable() {}
}
