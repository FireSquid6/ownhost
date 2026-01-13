export function parsePropertiesFile(text: string): Record<string, string> {
  const properties: Record<string, string> = {};
  const lines = text.split(/\r?\n/);

  let i = 0;
  while (i < lines.length) {
    let line = lines[i]!;
    i++;

    // Handle line continuation
    while (line.length > 0 && countTrailingBackslashes(line) % 2 === 1) {
      // Remove the trailing backslash
      line = line.slice(0, -1);

      if (i < lines.length) {
        // Add the next line, removing leading whitespace
        line += lines[i]!.replace(/^[ \t\f]+/, '');
        i++;
      } else {
        break;
      }
    }

    // Trim leading whitespace
    line = line.replace(/^[ \t\f]+/, '');

    // Skip empty lines and comments
    if (line === '' || line.startsWith('#') || line.startsWith('!')) {
      continue;
    }

    // Parse the key-value pair
    const { key, value } = parseLine(line);
    properties[key] = value;
  }

  return properties;
}

function countTrailingBackslashes(str: string): number {
  let count = 0;
  for (let i = str.length - 1; i >= 0 && str[i] === '\\'; i--) {
    count++;
  }
  return count;
}

function parseLine(line: string): { key: string; value: string } {
  let i = 0;
  let key = '';

  // Parse the key
  while (i < line.length) {
    const ch = line[i];

    if (ch === '\\' && i + 1 < line.length) {
      // Escaped character in key
      key += line[i + 1];
      i += 2;
    } else if (ch === '=' || ch === ':' || ch === ' ' || ch === '\t' || ch === '\f') {
      // Found delimiter
      break;
    } else {
      key += ch;
      i++;
    }
  }

  // Skip whitespace before delimiter
  while (i < line.length && (line[i] === ' ' || line[i] === '\t' || line[i] === '\f')) {
    i++;
  }

  // Skip the delimiter (= or :) if present
  if (i < line.length && (line[i] === '=' || line[i] === ':')) {
    i++; // Skip the delimiter
  }

  // Skip whitespace after delimiter
  while (i < line.length && (line[i] === ' ' || line[i] === '\t' || line[i] === '\f')) {
    i++;
  }

  // Parse the value
  let value = '';
  while (i < line.length) {
    const ch = line[i];

    if (ch === '\\' && i + 1 < line.length) {
      const next = line[i + 1];

      if (next === 'n') {
        value += '\n';
        i += 2;
      } else if (next === 'r') {
        value += '\r';
        i += 2;
      } else if (next === 't') {
        value += '\t';
        i += 2;
      } else if (next === 'u' && i + 5 < line.length) {
        // Unicode escape: \uXXXX
        const hex = line.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          value += String.fromCharCode(parseInt(hex, 16));
          i += 6;
        } else {
          // Invalid unicode escape, treat as literal
          value += next;
          i += 2;
        }
      } else {
        // Escaped character (like \\, \=, \:, \ , etc.)
        value += next;
        i += 2;
      }
    } else {
      value += ch;
      i++;
    }
  }

  return { key, value };
}

export function serializePropertiesFile(properties: Record<string, string>): string {
  let result = '';

  for (const [key, value] of Object.entries(properties)) {
    // Escape the key
    let escapedKey = '';
    for (const ch of key) {
      if (ch === '\\') {
        escapedKey += '\\\\';
      } else if (ch === '=') {
        escapedKey += '\\=';
      } else if (ch === ':') {
        escapedKey += '\\:';
      } else if (ch === ' ' || ch === '\t' || ch === '\f') {
        escapedKey += '\\' + ch;
      } else {
        escapedKey += ch;
      }
    }

    // Escape the value
    let escapedValue = '';
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];

      // Escape leading whitespace
      if (i === 0 && (ch === ' ' || ch === '\t' || ch === '\f')) {
        escapedValue += '\\' + ch;
      } else if (ch === '\\') {
        escapedValue += '\\\\';
      } else if (ch === '\n') {
        escapedValue += '\\n';
      } else if (ch === '\r') {
        escapedValue += '\\r';
      } else if (ch === '\t') {
        escapedValue += '\\t';
      } else {
        escapedValue += ch;
      }
    }

    result += `${escapedKey}=${escapedValue}\n`;
  }

  return result;
}
