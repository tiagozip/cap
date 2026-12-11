using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace Cap.Gate;

public static class CapGateExtensions
{
    public static IServiceCollection AddCapGate(this IServiceCollection services, Action<CapGateOptions>? configure = null)
    {
        services.AddOptions<CapGateOptions>()
            .Configure<IConfiguration>((options, configuration) =>
            {
                var url = Environment.GetEnvironmentVariable("CAP_GATE_URL");
                if (!string.IsNullOrEmpty(url)) options.GateUrl = url;
                var prefix = Environment.GetEnvironmentVariable("CAP_GATE_PREFIX");
                if (!string.IsNullOrEmpty(prefix)) options.Prefix = prefix;
                configuration.GetSection("CapGate").Bind(options);
            });
        if (configure is not null) services.Configure(configure);
        services.PostConfigure<CapGateOptions>(options =>
        {
            options.GateUrl = options.GateUrl.TrimEnd('/');
            var prefix = options.Prefix;
            if (!prefix.StartsWith('/')) prefix = "/" + prefix;
            if (!prefix.EndsWith('/')) prefix += "/";
            options.Prefix = prefix;
        });
        services.AddHttpClient<CapGateClient>((sp, client) =>
            {
                var options = sp.GetRequiredService<IOptions<CapGateOptions>>().Value;
                client.BaseAddress = new Uri(options.GateUrl);
                client.Timeout = System.Threading.Timeout.InfiniteTimeSpan;
            })
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                AllowAutoRedirect = false,
                UseCookies = false,
                AutomaticDecompression = DecompressionMethods.None,
                PooledConnectionIdleTimeout = TimeSpan.FromSeconds(90),
                UseProxy = false,
            })
            .SetHandlerLifetime(Timeout.InfiniteTimeSpan);
        return services;
    }

    public static IApplicationBuilder UseCapGate(this IApplicationBuilder app) => app.UseMiddleware<CapGateMiddleware>();
}
