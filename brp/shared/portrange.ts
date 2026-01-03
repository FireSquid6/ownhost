
export class PortRange {
  private ranges: Array<[number, number]> = [];

  addRange(start: number, end: number) {
    if (start > end) {
      throw new Error("Start port must be less than or equal to end port");
    }
    if (start < 0 || start > 65535 || end < 0 || end > 65535) {
      throw new Error("Port numbers must be between 0 and 65535");
    }

    // Store ranges as [start, end] tuples for memory efficiency
    this.ranges.push([start, end]);
  }

  has(port: number): boolean {
    for (const [start, end] of this.ranges) {
      if (port >= start && port <= end) {
        return true;
      }
    }
    return false;
  }

  forEach(callback: (port: number) => void): void {
    for (const [start, end] of this.ranges) {
      for (let port = start; port <= end; port++) {
        callback(port);
      }
    }
  }
}

// a string in the form: {number}-{number},{number}-{number},...
//
// it is possible for there to be leading and trailing spaces as well as
// a trailing comma. Make sure to acount for that
export function portRangeFromString(s: string): PortRange {
  const portRange = new PortRange();

  // Trim leading and trailing spaces
  const trimmed = s.trim();

  // Handle empty string
  if (trimmed === "" || trimmed === ",") {
    return portRange;
  }

  // Split by comma and process each range
  const parts = trimmed.split(",");

  for (const part of parts) {
    const trimmedPart = part.trim();

    // Skip empty parts (handles trailing commas)
    if (trimmedPart === "") {
      continue;
    }

    // Check if it's a range or single port
    if (trimmedPart.includes("-")) {
      const [startStr, endStr] = trimmedPart.split("-");
      const start = parseInt(startStr!.trim(), 10);
      const end = parseInt(endStr!.trim(), 10);

      if (isNaN(start) || isNaN(end)) {
        throw new Error(`Invalid port range: ${trimmedPart}`);
      }

      portRange.addRange(start, end);
    } else {
      // Single port number
      const port = parseInt(trimmedPart, 10);

      if (isNaN(port)) {
        throw new Error(`Invalid port number: ${trimmedPart}`);
      }

      portRange.addRange(port, port);
    }
  }

  return portRange;
}
