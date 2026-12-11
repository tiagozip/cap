package dev.trycap.gate;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

public final class CapGateOptions {
    private String gateUrl;
    private String prefix;
    private Duration timeout = Duration.ofSeconds(3);
    private boolean failOpen = true;
    private List<String> skip = new ArrayList<>();
    private List<String> trustedProxies = new ArrayList<>();

    public static CapGateOptions fromEnv() {
        return new CapGateOptions();
    }

    public String getGateUrl() {
        String url = present(gateUrl) ? gateUrl : present(System.getenv("CAP_GATE_URL")) ? System.getenv("CAP_GATE_URL") : "http://127.0.0.1:8923";
        return url.replaceAll("/+$", "");
    }

    public CapGateOptions setGateUrl(String gateUrl) {
        this.gateUrl = gateUrl;
        return this;
    }

    public String getPrefix() {
        String p = present(prefix) ? prefix : present(System.getenv("CAP_GATE_PREFIX")) ? System.getenv("CAP_GATE_PREFIX") : "/.cap/";
        if (!p.startsWith("/")) p = "/" + p;
        if (!p.endsWith("/")) p = p + "/";
        return p;
    }

    public CapGateOptions setPrefix(String prefix) {
        this.prefix = prefix;
        return this;
    }

    public Duration getTimeout() {
        return timeout;
    }

    public CapGateOptions setTimeout(Duration timeout) {
        this.timeout = timeout;
        return this;
    }

    public boolean isFailOpen() {
        return failOpen;
    }

    public CapGateOptions setFailOpen(boolean failOpen) {
        this.failOpen = failOpen;
        return this;
    }

    public List<String> getSkip() {
        return skip;
    }

    public CapGateOptions setSkip(List<String> skip) {
        this.skip = skip == null ? new ArrayList<>() : new ArrayList<>(skip);
        return this;
    }

    public List<String> getTrustedProxies() {
        return trustedProxies;
    }

    public CapGateOptions setTrustedProxies(List<String> trustedProxies) {
        this.trustedProxies = trustedProxies == null ? new ArrayList<>() : new ArrayList<>(trustedProxies);
        return this;
    }

    private static boolean present(String value) {
        return value != null && !value.isBlank();
    }
}
