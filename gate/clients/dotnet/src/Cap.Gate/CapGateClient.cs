namespace Cap.Gate;

public sealed class CapGateClient(HttpClient http)
{
    public HttpClient Http { get; } = http;
}
