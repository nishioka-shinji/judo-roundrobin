const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const HEXTET = /^[0-9a-f]{1,4}$/;

function ipv4ToHextets(v4: string): string[] | null {
  if (!IPV4.test(v4)) return null;
  const [a, b, c, d] = v4.split(".").map(Number) as [number, number, number, number];
  return [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
}

export function expandIPv6(input: string): string[] | null {
  let s = input.toLowerCase();
  const zone = s.indexOf("%");
  if (zone !== -1) s = s.slice(0, zone);
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  const lastColon = s.lastIndexOf(":");
  if (lastColon === -1) return null;
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = ipv4ToHextets(tail);
    if (!v4) return null;
    s = `${s.slice(0, lastColon + 1)}${v4.join(":")}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): string[] | null => {
    if (part === "") return [];
    const groups = part.split(":");
    return groups.every((g) => HEXTET.test(g)) ? groups : null;
  };
  const head = parse(halves[0]!);
  if (!head) return null;
  if (halves.length === 1) return head.length === 8 ? head.map((g) => g.padStart(4, "0")) : null;
  const rest = parse(halves[1]!);
  if (!rest) return null;
  const missing = 8 - head.length - rest.length;
  if (missing < 1) return null;
  return [...head, ...Array<string>(missing).fill("0"), ...rest].map((g) => g.padStart(4, "0"));
}

export function rateLimitKey(ip: string | null | undefined): string {
  const raw = (ip ?? "").trim();
  if (!raw) return "ip:unknown";
  if (IPV4.test(raw)) return `v4:${raw}`;
  const groups = expandIPv6(raw);
  if (!groups) return "ip:invalid";
  if (groups.slice(0, 5).every((g) => g === "0000") && groups[5] === "ffff") {
    const hi = parseInt(groups[6]!, 16);
    const lo = parseInt(groups[7]!, 16);
    return `v4:${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return `v6:${groups.slice(0, 4).join(":")}::/64`;
}
