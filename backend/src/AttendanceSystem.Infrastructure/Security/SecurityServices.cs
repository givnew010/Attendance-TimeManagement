using System.Security.Cryptography;
using System.Text;
using AttendanceSystem.Application.Abstractions;

namespace AttendanceSystem.Infrastructure.Security;

public sealed class PasswordHasherService : IPasswordHasher
{
    public string Hash(string password) => BCrypt.Net.BCrypt.EnhancedHashPassword(password, workFactor: 12);
    public bool Verify(string password, string storedHash) => BCrypt.Net.BCrypt.EnhancedVerify(password, storedHash);
}

/// <summary>
/// تشفير إعدادات اتصال أجهزة البصمة (ConnectionConfig) باستخدام AES-256-GCM (BE-07)
/// </summary>
public sealed class AesConnectionConfigProtector : IConnectionConfigProtector
{
    private readonly byte[] _key;

    public AesConnectionConfigProtector(string secretSeed)
    {
        _key = SHA256.HashData(Encoding.UTF8.GetBytes(secretSeed));
    }

    public string Encrypt(string plainJson)
    {
        var nonce = RandomNumberGenerator.GetBytes(12);
        var plainBytes = Encoding.UTF8.GetBytes(plainJson);
        var cipher = new byte[plainBytes.Length];
        var tag = new byte[16];

        using var aes = new AesGcm(_key, 16);
        aes.Encrypt(nonce, plainBytes, cipher, tag);

        return $"{Convert.ToBase64String(nonce)}.{Convert.ToBase64String(tag)}.{Convert.ToBase64String(cipher)}";
    }

    public string Decrypt(string cipherText)
    {
        var parts = cipherText.Split('.');
        var nonce = Convert.FromBase64String(parts[0]);
        var tag = Convert.FromBase64String(parts[1]);
        var cipher = Convert.FromBase64String(parts[2]);
        var plain = new byte[cipher.Length];

        using var aes = new AesGcm(_key, 16);
        aes.Decrypt(nonce, cipher, tag, plain);

        return Encoding.UTF8.GetString(plain);
    }
}
