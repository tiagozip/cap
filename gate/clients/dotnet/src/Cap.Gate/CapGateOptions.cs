namespace Cap.Gate;

public sealed class CapGateOptions
{
    public string GateUrl { get; set; } = "http://127.0.0.1:8923";
    public string Prefix { get; set; } = "/.cap/";
    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(3);
    public bool FailOpen { get; set; } = true;
    public List<string> Skip { get; set; } = new();
    public List<string> TrustedProxies { get; set; } = new();
}
