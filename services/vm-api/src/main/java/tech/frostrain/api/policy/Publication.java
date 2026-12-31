package tech.frostrain.api.policy;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.stereotype.Service;

@Service
public class Publication {
    private final FileSystemResource bundle;

    public Publication(@Value("${policy.file}") String path) {
        bundle = new FileSystemResource(path);
        if (!bundle.isReadable()) throw new IllegalStateException("Policy bundle unavailable");
    }

    public FileSystemResource active() { return bundle; }
}
