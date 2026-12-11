package dev.trycap.gate;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("cap.gate")
public class CapGateProperties {
    private String url;
    private String prefix;
    private Duration timeout = Duration.ofSeconds(3);
    private boolean failOpen = true;
    private List<String> skip = new ArrayList<>();
    private List<String> trustedProxies = new ArrayList<>();
    private int order = Integer.MIN_VALUE + 10;

    public String getUrl() { return url; }
    public void setUrl(String url) { this.url = url; }
    public String getPrefix() { return prefix; }
    public void setPrefix(String prefix) { this.prefix = prefix; }
    public Duration getTimeout() { return timeout; }
    public void setTimeout(Duration timeout) { this.timeout = timeout; }
    public boolean isFailOpen() { return failOpen; }
    public void setFailOpen(boolean failOpen) { this.failOpen = failOpen; }
    public List<String> getSkip() { return skip; }
    public void setSkip(List<String> skip) { this.skip = skip; }
    public List<String> getTrustedProxies() { return trustedProxies; }
    public void setTrustedProxies(List<String> trustedProxies) { this.trustedProxies = trustedProxies; }
    public int getOrder() { return order; }
    public void setOrder(int order) { this.order = order; }
}
