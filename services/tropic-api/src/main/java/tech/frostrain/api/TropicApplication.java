/** Tropic 主网关与业务 API 服务启动入口 */
package tech.frostrain.api;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class TropicApplication {
    public static void main(String[] args) {
        SpringApplication.run(TropicApplication.class, args);
    }
}
