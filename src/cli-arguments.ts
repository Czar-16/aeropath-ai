export const usage = `Usage: python run.py --scene PATH --request TEXT --out PATH [--session PATH] [--log PATH]
       python run.py --help

--scene    Input scene JSON
--request  Navigation request, passed verbatim
--out      Validated result JSON
--session  Read and save constraints between requests
--log      JSONL trace (default: OUT.jsonl)
--help     Show this help`;

const flags = ["scene", "request", "out", "session", "log"] as const;
type Flag = typeof flags[number];

/** Keep every path operand for collision checks, including on malformed invocations. */
export function parseArguments(args: readonly string[]) {
  const values: Record<Flag, string[]> = { scene: [], request: [], out: [], session: [], log: [] };
  const seen = new Set<Flag>();
  let error: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    const equals = token.indexOf("=");
    const option = equals < 0 ? token : token.slice(0, equals);
    const flag = flags.find((name) => option === "--" + name);
    if (!flag) {
      error ??= "Unknown argument. See --help for usage.";
      continue;
    }
    if (seen.has(flag)) error ??= `Duplicate --${flag} argument.`;
    seen.add(flag);
    const next = args[index + 1];
    const value = equals >= 0 ? token.slice(equals + 1)
      : next !== undefined && !next.startsWith("--") && next !== "-h" ? args[++index] : undefined;
    if (value !== undefined) values[flag].push(value);
    if (!value?.trim()) error ??= `Missing value for --${flag}.`;
  }
  for (const name of ["scene", "request", "out"] as const) {
    if (!seen.has(name)) error ??= `Missing required --${name} argument.`;
  }
  const help = args.length === 1 && (args[0] === "--help" || args[0] === "-h");
  return { values, error, help };
}
