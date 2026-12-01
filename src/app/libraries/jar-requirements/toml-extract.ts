/** One `key = value` pair inside a TOML table. */
export type TomlTable = Record<string, string | boolean>;

/** The few parts of a mods.toml this app reads. */
export interface ModsTomlData {
  /** Top-level keys (before any table header). */
  top: TomlTable;
  /** `[[dependencies.<owner>]]` entries (`modId` is a key in the table), in file order. */
  dependencies: { owner: string; table: TomlTable }[];
}

const DEP_HEADER =
  /^\[\[\s*dependencies\.(?:"([^"]+)"|'([^']+)'|([^\s\]]+))\s*\]\]/;

/**
 * Extracts top-level keys and `[[dependencies.<modid>]]` entries from a
 * mods.toml. Not a full TOML parser: only string and boolean values are
 * kept; other tables are skipped. Never throws.
 */
export function extractModsToml(text: string): ModsTomlData {
  const data: ModsTomlData = { top: {}, dependencies: [] };
  let current: TomlTable | null = data.top;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    if (line.startsWith('[')) {
      current = openTable(line, data);
      continue;
    }
    const pair = parsePair(line);
    if (pair && current) current[pair[0]] = pair[1];
  }
  return data;
}

function openTable(header: string, data: ModsTomlData): TomlTable | null {
  const match = DEP_HEADER.exec(header);
  if (!match) return null;
  const table: TomlTable = {};
  data.dependencies.push({
    owner: match[1] ?? match[2] ?? match[3],
    table
  });
  return table;
}

function parsePair(line: string): [string, string | boolean] | null {
  const eq = line.indexOf('=');
  if (eq < 0) return null;
  const key = line
    .slice(0, eq)
    .trim()
    .replace(/^["']|["']$/g, '');
  const value = parseValue(line.slice(eq + 1).trim());
  return value === null ? null : [key, value];
}

function parseValue(rest: string): string | boolean | null {
  const quote = rest[0];
  if (quote === '"' || quote === "'") {
    const end =
      quote === '"' ? closingDoubleQuote(rest) : rest.indexOf(quote, 1);
    if (end < 0) return null;
    const body = rest.slice(1, end);
    return quote === '"' ? body.replace(/\\(["\\])/g, '$1') : body;
  }
  const bare = rest.replace(/\s*#.*$/, '');
  if (bare === 'true') return true;
  if (bare === 'false') return false;
  return null;
}

function closingDoubleQuote(rest: string): number {
  for (let i = 1; i < rest.length; i++) {
    if (rest[i] === '\\') i++;
    else if (rest[i] === '"') return i;
  }
  return -1;
}
