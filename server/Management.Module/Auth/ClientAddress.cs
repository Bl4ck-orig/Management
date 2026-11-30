using System.Net;
using System.Net.Sockets;

namespace Management.Module.Auth;

/// <summary>Who is knocking, for the sign-in limits.</summary>
public static class ClientAddress
{
    /// <summary>
    /// One limit per connection: the IPv4 address, or for IPv6 its /64 network. A home or phone gets a whole /64 and
    /// could otherwise try every password from a fresh address.
    /// </summary>
    public static string LimitKey(IPAddress? address)
    {
        if (address is null) return "unknown";
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        if (address.AddressFamily != AddressFamily.InterNetworkV6) return address.ToString();
        var bytes = address.GetAddressBytes();
        Array.Clear(bytes, 8, 8);
        return $"{new IPAddress(bytes)}/64";
    }
}
