package dev.trycap.gate;

import jakarta.servlet.Filter;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;

@AutoConfiguration
@ConditionalOnClass({Filter.class, FilterRegistrationBean.class})
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@ConditionalOnProperty(prefix = "cap.gate", name = "url")
@EnableConfigurationProperties(CapGateProperties.class)
public class CapGateAutoConfiguration {
    @Bean
    @ConditionalOnMissingBean(name = "capGateFilter")
    public FilterRegistrationBean<CapGateFilter> capGateFilter(CapGateProperties properties) {
        CapGateOptions options = new CapGateOptions()
                .setGateUrl(properties.getUrl())
                .setPrefix(properties.getPrefix())
                .setTimeout(properties.getTimeout())
                .setFailOpen(properties.isFailOpen())
                .setSkip(properties.getSkip())
                .setTrustedProxies(properties.getTrustedProxies());
        FilterRegistrationBean<CapGateFilter> registration = new FilterRegistrationBean<>(new CapGateFilter(options));
        registration.setName("capGateFilter");
        registration.addUrlPatterns("/*");
        registration.setOrder(properties.getOrder());
        return registration;
    }
}
