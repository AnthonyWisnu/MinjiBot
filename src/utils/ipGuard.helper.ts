import net from "node:net";

export function normalizeHostname(rawHostname: string): string {
  const unbracketed =
    rawHostname.startsWith("[") && rawHostname.endsWith("]")
      ? rawHostname.slice(1, -1)
      : rawHostname;
  return unbracketed.toLowerCase().replace(/\.+$/, "");
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((part) => (/^\d+$/.test(part) ? Number(part) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0, nums[3] ?? 0];
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return true;
  const [a, b, c] = octets;

  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function extractMappedIpv4FromIpv6(normalizedIpv6: string): string | null {
  const dottedMatch = /^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/i.exec(normalizedIpv6);
  if (dottedMatch?.[1]) return dottedMatch[1];

  const hexMatch = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(normalizedIpv6);
  if (hexMatch?.[1] && hexMatch[2]) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    return `${String((hi >> 8) & 0xff)}.${String(hi & 0xff)}.${String((lo >> 8) & 0xff)}.${String(lo & 0xff)}`;
  }
  return null;
}

export function isPrivateOrReservedIp(ipInput: string): boolean {
  const withoutZone = normalizeHostname(ipInput).split("%")[0] ?? "";
  if (!withoutZone) return true;

  const version = net.isIP(withoutZone);
  if (version === 4) return isPrivateOrReservedIpv4(withoutZone);
  if (version !== 6) return true;

  const lower = withoutZone.toLowerCase();
  if (
    lower === "::" ||
    lower === "::1" ||
    lower === "0:0:0:0:0:0:0:0" ||
    lower === "0:0:0:0:0:0:0:1"
  ) {
    return true;
  }

  const mappedIpv4 = extractMappedIpv4FromIpv6(lower);
  if (mappedIpv4) return isPrivateOrReservedIpv4(mappedIpv4);

  const firstHextetStr = lower.split(":")[0] ?? "";
  if (firstHextetStr) {
    const firstHextet = parseInt(firstHextetStr, 16);
    if (!Number.isNaN(firstHextet)) {
      if ((firstHextet & 0xfe00) === 0xfc00) return true;
      if ((firstHextet & 0xffc0) === 0xfe80) return true;
      if ((firstHextet & 0xffc0) === 0xfec0) return true;
      if ((firstHextet & 0xff00) === 0xff00) return true;
    }
  }

  return lower.startsWith("2001:db8:") || lower.startsWith("2001:0db8:");
}
