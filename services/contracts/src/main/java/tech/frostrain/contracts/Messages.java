/** 跨微服务共享消息契约记录（天气预报、实时汇率、提醒载荷等） */
package tech.frostrain.contracts;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 跨服务共享的消息契约定义（DTO 记录类）。
 * 用于 tropic-api、tropic-collector 与 tropic-notifier 之间的内部 HTTP/JSON 通信。
 */
public final class Messages {
    private Messages() {}
    /** 仅在受保护的内部网关传输已验证的邮件地址，事件键不包含可读个人资料。 */
    public record Mail(String key,String address,String subject,String content) {}
    public record MailStatus(boolean ready) {}

    /** 单日天气预报记录（日期、最高温、最低温、降水概率/毫米、WMO 天气码）。 */
    public record ForecastDay(LocalDate date, double high, double low, Integer rain, Integer weatherCode) {}
    /** 城市天气预报响应（数据源、时区、拉取时间戳及逐日预报列表）。 */
    public record Forecast(String source, String timezone, long fetchedAt, List<ForecastDay> days) {}
    /** 汇率快照响应（基准币种、数据源、拉取时间戳及各币种兑换比率）。 */
    public record ExchangeRates(String base, String source, long fetchedAt, Map<String, Double> rates) {}
    /** 出发提醒事件载荷（事件 ID、所属用户标识、工作区版本号、最近出发日期）。 */
    public record Reminder(UUID eventId, String owner, long revision, LocalDate departure) {}
    /** 用户提醒收件箱状态（最近出发日期及当前是否到期需提醒）。 */
    public record Inbox(LocalDate departure, boolean due) {}
    /** 内部网关委托通知服务校验外部 Webhook 回调地址所有权的挑战请求。 */
    public record WebhookChallenge(String url, String secret, String subscriptionId) {}
    /** 外部 Webhook 所有权挑战校验结果。 */
    public record WebhookVerified(boolean verified) {}
    /** 内部网关委托通知服务向外部公网 HTTPS 地址投递签名事件载荷的请求。 */
    public record WebhookDelivery(String url, String secret, String subscriptionId, String eventId, String payload) {}
    /** 外部 Webhook 投递响应状态。 */
    public record WebhookResult(int status) {}
}
