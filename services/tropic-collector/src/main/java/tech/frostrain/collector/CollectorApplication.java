/** Tropic 外部数据采集与瓦片代理微服务启动入口 */
package tech.frostrain.collector;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.context.annotation.Bean;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.config.Customizer;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;

@SpringBootApplication
@EnableScheduling
public class CollectorApplication {
    public static void main(String[] args) {
        SpringApplication.run(CollectorApplication.class, args);
    }

    @Bean
    InMemoryUserDetailsManager gateway(@Value("${worker.secret}") String secret) {
        if (secret.isBlank()) throw new IllegalArgumentException("Missing gateway secret");
        return new InMemoryUserDetailsManager(User.withUsername("gateway")
            .password("{noop}" + secret).roles("GATEWAY").build());
    }

    @Bean
    SecurityFilterChain internal(HttpSecurity http) throws Exception {
        return http.sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .csrf(c -> c.ignoringRequestMatchers("/internal/v1/**"))
            .httpBasic(Customizer.withDefaults())
            .authorizeHttpRequests(a -> a.requestMatchers("/actuator/health").permitAll()
                .requestMatchers("/internal/v1/**").hasRole("GATEWAY").anyRequest().denyAll())
            .build();
    }
}
