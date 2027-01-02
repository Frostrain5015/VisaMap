/** 工作区读写、评估计算与收件箱 HTTP 接口控制器 */
package tech.frostrain.api.web;

import jakarta.validation.Valid;
import tech.frostrain.api.eligibility.Assessments;
import java.security.Principal;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.web.bind.annotation.*;
import tech.frostrain.api.workspace.WorkspaceService;
import tech.frostrain.api.workspace.WorkspaceService.Snapshot;
import tech.frostrain.contracts.Messages.Inbox;

@RestController
@RequestMapping("/api/v2")
public record WorkspaceController(WorkspaceService workspaces, Assessments assessments) {
    public static String owner(Principal account) {
        if (account instanceof OAuth2AuthenticationToken token && token.getPrincipal() instanceof OidcUser user)
            return user.getIssuer() + "|" + user.getSubject();
        return "local|" + account.getName();
    }

    @GetMapping("/evaluations")
    Assessments.Response evaluate(Principal account, @RequestParam long revision) {
        return assessments.evaluate(owner(account),revision);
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

    @PostMapping("/workspace/favorites")
    WorkspaceService.FavoritesView setFavorite(
            Principal account,
            @RequestBody @Valid WorkspaceService.FavoritePatch patch) {
        return new WorkspaceService.FavoritesView(
            workspaces.setFavorite(owner(account), patch.item(), patch.starred())
        );
    }
}
