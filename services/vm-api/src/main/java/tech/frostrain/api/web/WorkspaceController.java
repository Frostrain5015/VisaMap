package tech.frostrain.api.web;

import jakarta.validation.Valid;
import java.security.Principal;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.web.bind.annotation.*;
import tech.frostrain.api.workspace.WorkspaceService;
import tech.frostrain.api.workspace.WorkspaceService.Snapshot;
import tech.frostrain.contracts.Messages.Inbox;

@RestController
@RequestMapping("/api/v2")
public record WorkspaceController(WorkspaceService workspaces) {
    private String owner(Principal account) {
        if (account instanceof OAuth2AuthenticationToken token && token.getPrincipal() instanceof OidcUser user)
            return user.getIssuer() + "|" + user.getSubject();
        return "local|" + account.getName();
    }

    @GetMapping("/workspace")
    Snapshot load(Principal account) {
        return workspaces.load(owner(account));
    }

    @GetMapping("/inbox")
    Inbox inbox(Principal account) {
        return workspaces.inbox(owner(account));
    }

    @PutMapping("/workspace")
    Snapshot save(Principal account, @RequestBody @Valid Snapshot next) {
        return workspaces.save(owner(account), next);
    }
}
