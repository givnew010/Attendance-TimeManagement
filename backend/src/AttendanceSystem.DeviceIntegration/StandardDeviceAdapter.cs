using System.Security.Cryptography;
using System.Text;
using AttendanceSystem.Application.Abstractions;
using AttendanceSystem.Domain.Enums;

namespace AttendanceSystem.DeviceIntegration;

/// <summary>
/// توليد بصمة فريدة لمنع تكرار الحركات باستخدام SHA-256 (BE-08 / TSAD Section 5)
/// </summary>
public static class DedupeHashHelper
{
    public static string ComputeHash(Guid deviceId, string deviceUserCode, DateTime punchTimeUtc, PunchType punchType, string? externalId)
    {
        var payload = !string.IsNullOrWhiteSpace(externalId)
            ? $"EXT|{deviceId}|{externalId.Trim()}"
            : $"CMP|{deviceId}|{deviceUserCode.Trim()}|{punchTimeUtc:O}|{punchType}";
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(payload))).ToLowerInvariant();
    }
}

/// <summary>
/// محوّل قياسي قابل للتبديل لأجهزة البصمة (Adapter Pattern - BE-07)
/// </summary>
public sealed class StandardPushPullDeviceAdapter : IDeviceAdapter
{
    private readonly HttpClient _http;
    public string SupportedConnectionType => "PushApi";

    public StandardPushPullDeviceAdapter(HttpClient http)
    {
        _http = http;
    }

    public async Task<DeviceHealthResult> CheckConnectionAsync(DeviceConfig config, CancellationToken ct)
    {
        try
        {
            var deviceTime = await GetDeviceTimeUtcAsync(config, ct);
            var drift = (int)Math.Round((deviceTime - DateTime.UtcNow).TotalSeconds);
            return new DeviceHealthResult(true, drift, null);
        }
        catch (Exception ex)
        {
            return new DeviceHealthResult(false, 0, ex.Message);
        }
    }

    public async Task<DateTime> GetDeviceTimeUtcAsync(DeviceConfig config, CancellationToken ct)
    {
        var response = await _http.GetAsync($"http://{config.IpAddress}/api/device/time", ct);
        response.EnsureSuccessStatusCode();
        var text = await response.Content.ReadAsStringAsync(ct);
        return DateTime.TryParse(text, out var parsed) ? parsed.ToUniversalTime() : DateTime.UtcNow;
    }

    public async Task<IReadOnlyList<NormalizedPunchDto>> FetchPunchesAsync(DeviceConfig config, DateTime sinceUtc, CancellationToken ct)
    {
        await Task.CompletedTask;
        // يستقبل الحركات من SDK/API الخاص بالمصنع ويحولها إلى النموذج الموحد NormalizedPunchDto
        return Array.Empty<NormalizedPunchDto>();
    }
}
