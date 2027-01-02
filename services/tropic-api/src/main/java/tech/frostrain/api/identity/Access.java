/** 安全与身份认证配置：集成 Frost ID OAuth2 PKCE 登录、本地开发模式及接口访问控制 */
package tech.frostrain.api.identity;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.oauth2.client.registration.*;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.ClientAuthenticationMethod;
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestCustomizers;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.bind.annotation.*;

@Configuration
@RestController
public class Access {
    private final boolean local;
    private final String issuerOrigin;

    public Access(Environment env, @Value("${frost.issuer:https://frostrain.tech}") String issuer) {
        local = env.matchesProfiles("local");
        issuerOrigin = issuer.replaceAll("/+$", "");
    }

    @Profile("!local")
    @Bean
    ClientRegistrationRepository frost(
            @Value("${frost.issuer}") String issuer, @Value("${frost.client-id}") String id,
            @Value("${frost.client-secret}") String secret, @Value("${frost.origin}") String origin) {
        if (!(issuer.startsWith("https://") && origin.startsWith("https://")) || secret.isBlank())
            throw new IllegalArgumentException("Frost ID requires HTTPS and a confidential client");
        var client = ClientRegistration.withRegistrationId("frost")
            .clientName("Frost ID").clientId(id).clientSecret(secret)
            .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_POST)
            .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
            .scope("openid", "profile", "email").redirectUri(origin + "/api/auth/callback")
            .issuerUri(issuer).authorizationUri(issuer + "/oauth/authorize")
            .tokenUri(issuer + "/oauth/token").userInfoUri(issuer + "/oauth/userinfo")
            .jwkSetUri(issuer + "/oauth/jwks")
            .userNameAttributeName("sub").build();
        return new InMemoryClientRegistrationRepository(client);
    }

    @Profile("local")
    @Bean
    InMemoryUserDetailsManager developer(@Value("${local.password}") String password) {
        if (password.isBlank()) throw new IllegalArgumentException("Missing local password");
        return new InMemoryUserDetailsManager(User.withUsername("traveler")
            .password("{noop}" + password).roles("USER").build());
    }

    record Session(
            boolean authenticated,
            boolean local,
            String csrfToken,
            String username,
            String avatarUrl) {}

    private static String firstString(java.util.Map<String, Object> attrs, String... keys) {
        for (String key : keys) {
            Object val = attrs.get(key);
            if (val instanceof String s && !s.isBlank()) return s.trim();
        }
        return null;
    }

    @GetMapping("/api/auth/session")
    Session session(Authentication auth, CsrfToken csrf) {
        if (auth == null || !auth.isAuthenticated()) {
            return new Session(false, local, csrf.getToken(), null, null);
        }
        String username = null;
        String avatarUrl = null;
        if (auth instanceof OAuth2AuthenticationToken oauth && oauth.getPrincipal() instanceof OAuth2User user) {
            var attrs = user.getAttributes();
            username = firstString(attrs, "preferred_username", "username", "name", "email");
            String pic = firstString(attrs, "picture", "avatar", "avatar_url");
            if (pic != null) {
                avatarUrl = pic.startsWith("/") ? issuerOrigin + pic : pic;
            }
        } else {
            username = auth.getName();
        }
        return new Session(true, local, csrf.getToken(), username, avatarUrl);
    }

    @Bean
    SecurityFilterChain gateway(HttpSecurity http, ObjectProvider<ClientRegistrationRepository> clients)
            throws Exception {
        http.csrf(c -> c.ignoringRequestMatchers("/oauth/register","/oauth/token"))
            .authorizeHttpRequests(a -> a.requestMatchers("/.well-known/oauth-authorization-server",
                "/.well-known/oauth-protected-resource","/.well-known/oauth-protected-resource/mcp",
                "/oauth/authorize","/oauth/token","/oauth/register").permitAll()
                .requestMatchers("/", "/index.html", "/assets/**", "/favicon.svg",
                "/api/auth/session", "/actuator/health", "/error").permitAll().anyRequest().authenticated())
            .exceptionHandling(e -> e.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
            .requestCache(c -> c.disable())
            .logout(l -> l.logoutUrl("/api/auth/logout")
                .logoutSuccessHandler((req, res, auth) -> res.setStatus(204)));
        if (local) {
            http.formLogin(f -> f.loginProcessingUrl("/api/auth/local")
                .successHandler((req, res, auth) -> res.setStatus(204))
                .failureHandler((req, res, err) -> res.setStatus(401)).permitAll());
        } else {
            var resolver = new DefaultOAuth2AuthorizationRequestResolver(clients.getObject(), "/oauth2/authorization");
            resolver.setAuthorizationRequestCustomizer(OAuth2AuthorizationRequestCustomizers.withPkce());
            http.oauth2Login(o -> o.authorizationEndpoint(a -> a.authorizationRequestResolver(resolver))
                .redirectionEndpoint(r -> r.baseUri("/api/auth/callback"))
                .successHandler((req,res,auth)->res.sendRedirect(
                    req.getSession().getAttribute("assistant")==null ? "/" : "/?connect")).failureUrl("/?authError").permitAll());
        }
        return http.build();
    }
}
