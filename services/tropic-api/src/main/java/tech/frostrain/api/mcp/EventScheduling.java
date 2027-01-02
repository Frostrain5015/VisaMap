package tech.frostrain.api.mcp;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/** 防止第三方回调耗时影响邮件服务及既有后台任务。 */
@Configuration
class EventScheduling {
    @Bean(name="mcpEventScheduler",defaultCandidate=false)
    ThreadPoolTaskScheduler eventsScheduler(){
        var scheduler=new ThreadPoolTaskScheduler();scheduler.setPoolSize(2);scheduler.setThreadNamePrefix("tropic-mcp-events-");return scheduler;
    }
}
