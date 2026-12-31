package tech.frostrain.api;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class VisaMap {
    public static void main(String[] args) {
        SpringApplication.run(VisaMap.class, args);
    }
}
