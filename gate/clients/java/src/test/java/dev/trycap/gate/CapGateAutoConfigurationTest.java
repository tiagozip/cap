package dev.trycap.gate;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.boot.web.servlet.FilterRegistrationBean;

class CapGateAutoConfigurationTest {
    private final WebApplicationContextRunner runner = new WebApplicationContextRunner()
            .withConfiguration(AutoConfigurations.of(CapGateAutoConfiguration.class));

    @Test
    void registersFilterWhenUrlSet() {
        runner.withPropertyValues("cap.gate.url=http://127.0.0.1:8923", "cap.gate.skip=/healthz,/ready")
                .run(context -> {
                    assertThat(context).hasBean("capGateFilter");
                    FilterRegistrationBean<?> bean = context.getBean("capGateFilter", FilterRegistrationBean.class);
                    assertThat(bean.getFilter()).isInstanceOf(CapGateFilter.class);
                    assertThat(context.getBean(CapGateProperties.class).getSkip()).containsExactly("/healthz", "/ready");
                });
    }

    @Test
    void staysOffWithoutUrl() {
        runner.run(context -> assertThat(context).doesNotHaveBean("capGateFilter"));
    }
}
