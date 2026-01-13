import { test, expect, describe } from "bun:test";
import { parsePropertiesFile, serializePropertiesFile } from "../src/properties-reader";

describe("parsePropertiesFile", () => {
  test("ignores comments starting with #", () => {
    const input = "# This is a comment\nkey=value";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ key: "value" });
  });

  test("ignores comments starting with !", () => {
    const input = "! This is a comment\nkey=value";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ key: "value" });
  });

  test("ignores blank lines", () => {
    const input = "key1=value1\n\n\nkey2=value2";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ key1: "value1", key2: "value2" });
  });

  test("parses key-value pairs with = delimiter", () => {
    const input = "website=https://en.wikipedia.org/";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ website: "https://en.wikipedia.org/" });
  });

  test("parses key-value pairs with : delimiter", () => {
    const input = "language:English";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ language: "English" });
  });

  test("parses key-value pairs with whitespace delimiter", () => {
    const input = "topic .properties files";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ topic: ".properties files" });
  });

  test("creates empty value for key without delimiter", () => {
    const input = "empty";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ empty: "" });
  });

  test("ignores whitespace around key, delimiter, and value", () => {
    const input = "hello = hello";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ hello: "hello" });
  });

  test("preserves leading whitespace when escaped", () => {
    const input = "whitespaceStart=\\ <-This space is not ignored.";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ whitespaceStart: " <-This space is not ignored." });
  });

  test("later keys override earlier keys", () => {
    const input = "duplicateKey=first\nduplicateKey=second";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ duplicateKey: "second" });
  });

  test("handles escaped delimiter characters in keys", () => {
    const input = "delimiterCharacters\\:\\=\\ =This is the value for the key \"delimiterCharacters\\:\\=\\ \"";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ "delimiterCharacters:= ": "This is the value for the key \"delimiterCharacters:= \"" });
  });

  test("handles multiline values with backslash continuation", () => {
    const input = "multiline=This line \\\ncontinues";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ multiline: "This line continues" });
  });

  test("handles escaped backslashes", () => {
    const input = "path=c:\\\\wiki\\\\templates";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ path: "c:\\wiki\\templates" });
  });

  test("even number of backslashes at EOL does not continue", () => {
    const input = "evenKey=This is on one line\\\\\n# This line is a normal comment";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ evenKey: "This is on one line\\" });
  });

  test("odd number of backslashes at EOL continues to next line", () => {
    const input = "oddKey=This is line one and\\\\\\\n# This is line two";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ oddKey: "This is line one and\\# This is line two" });
  });

  test("removes leading whitespace from continuation lines", () => {
    const input = "welcome=Welcome to \\\n          Wikipedia!";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ welcome: "Welcome to Wikipedia!" });
  });

  test("handles escape sequences \\n, \\r, \\t", () => {
    const input = "valueWithEscapes=This is a newline\\n and a carriage return\\r and a tab\\t.";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ valueWithEscapes: "This is a newline\n and a carriage return\r and a tab\t." });
  });

  test("handles Unicode escape sequences", () => {
    const input = "encodedHelloInJapanese=\\u3053\\u3093\\u306b\\u3061\\u306f";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ encodedHelloInJapanese: "こんにちは" });
  });

  test("handles UTF-8 characters directly", () => {
    const input = "helloInJapanese=こんにちは";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({ helloInJapanese: "こんにちは" });
  });

  test("parses the full example file", () => {
    const input = `# You are reading a comment in ".properties" file.
! The exclamation mark ('!') can also be used for comments.
# Comments are ignored.
# Blank lines are also ignored.

# Lines with "properties" contain a key and a value separated by a delimiting character.
# There are 3 delimiting characters: equal ('='), colon (':') and whitespace (' ', '\\t' and '\\f').
website = https://en.wikipedia.org/
language : English
topic .properties files
# A word on a line will just create a key with no value.
empty
# Whitespace that appears between the key, the delimiter and the value is ignored.
# This means that the following are equivalent (other than for readability).
hello=hello
hello = hello
# To start the value with whitespace, escape it with a backslash ('\\').
whitespaceStart = \\ <-This space is not ignored.
# Keys with the same name will be overwritten by the key that is the furthest in a file.
# For example the final value for "duplicateKey" will be "second".
duplicateKey = first
duplicateKey = second
# To use the delimiter characters inside a key, you need to escape them with a ('\\').
# However, there is no need to do this in the value.
delimiterCharacters\\:\\=\\ = This is the value for the key "delimiterCharacters\\:\\=\\ "
# Adding a backslash ('\\') at the end of a line means that the value continues on the next line.
multiline = This line \\
continues
# If you want your value to include a backslash ('\\'), it should be escaped by another backslash ('\\').
path = c:\\\\wiki\\\\templates
# This means that if the number of backslashes ('\\') at the end of the line is even, the next line is not included in the value.
# In the following example, the value for "evenKey" is "This is on one line\\".
evenKey = This is on one line\\\\
# This line is a normal comment and is not included in the value for "evenKey".
# If the number of backslash ('\\') is odd, then the next line is included in the value.
# In the following example, the value for "oddKey" is "This is line one and\\# This is line two".
oddKey = This is line one and\\\\\\
# This is line two
# Whitespace characters at the beginning of a line is removed.
# Make sure to add the spaces you need before the backslash ('\\') on the first line.
# If you add them at the beginning of the next line, they will be removed.
# In the following example, the value for "welcome" is "Welcome to Wikipedia!".
welcome = Welcome to \\
          Wikipedia!
# If you need to add newlines and carriage returns, they need to be escaped using ('\\n') and ('\\r') respectively.
# You can also optionally escape tabs with ('\\t') for readability purposes.
valueWithEscapes = This is a newline\\n and a carriage return\\r and a tab\\t.
# You can also use Unicode escape characters (maximum of four hexadecimal digits).
# In the following example, the value for "encodedHelloInJapanese" is "こんにちは".
encodedHelloInJapanese = \\u3053\\u3093\\u306b\\u3061\\u306f
# But with more modern file encodings like UTF-8, you can directly use supported characters.
helloInJapanese = こんにちは`;

    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      website: "https://en.wikipedia.org/",
      language: "English",
      topic: ".properties files",
      empty: "",
      hello: "hello",
      whitespaceStart: " <-This space is not ignored.",
      duplicateKey: "second",
      "delimiterCharacters:= ": "This is the value for the key \"delimiterCharacters:= \"",
      multiline: "This line continues",
      path: "c:\\wiki\\templates",
      evenKey: "This is on one line\\",
      oddKey: "This is line one and\\# This is line two",
      welcome: "Welcome to Wikipedia!",
      valueWithEscapes: "This is a newline\n and a carriage return\r and a tab\t.",
      encodedHelloInJapanese: "こんにちは",
      helloInJapanese: "こんにちは",
    });
  });
});

describe("parsePropertiesFile - Minecraft server.properties", () => {
  test("parses empty values", () => {
    const input = "server-ip=\nlevel-seed=\nrcon.password=";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      "server-ip": "",
      "level-seed": "",
      "rcon.password": "",
    });
  });

  test("parses properties with dots in keys", () => {
    const input = "query.port=25565\nrcon.port=25575\nrcon.password=secret123";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      "query.port": "25565",
      "rcon.port": "25575",
      "rcon.password": "secret123",
    });
  });

  test("parses escaped colons in values", () => {
    const input = "level-type=minecraft\\:normal";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      "level-type": "minecraft:normal",
    });
  });

  test("parses JSON-like values", () => {
    const input = "generator-settings={}";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      "generator-settings": "{}",
    });
  });

  test("parses boolean values as strings", () => {
    const input = "allow-flight=false\nonline-mode=true\nhardcore=false";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      "allow-flight": "false",
      "online-mode": "true",
      "hardcore": "false",
    });
  });

  test("parses numeric values as strings", () => {
    const input = "max-players=20\nserver-port=25565\nview-distance=10";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      "max-players": "20",
      "server-port": "25565",
      "view-distance": "10",
    });
  });

  test("parses multi-word text values", () => {
    const input = "motd=A Minecraft Server\nbug-report-link=";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      motd: "A Minecraft Server",
      "bug-report-link": "",
    });
  });

  test("parses comments with timestamps", () => {
    const input = "#Minecraft server properties\n#Mon Jan 13 12:00:00 UTC 2026\nmax-players=20";
    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      "max-players": "20",
    });
  });

  test("parses full Minecraft server.properties example", () => {
    const input = `#Minecraft server properties
#Mon Jan 13 12:00:00 UTC 2026
accepts-transfers=false
allow-flight=false
broadcast-console-to-ops=true
difficulty=easy
enable-query=false
gamemode=survival
generator-settings={}
level-name=world
level-seed=
level-type=minecraft\\:normal
max-players=20
max-tick-time=60000
motd=A Minecraft Server
online-mode=true
query.port=25565
rcon.password=
rcon.port=25575
server-ip=
server-port=25565
view-distance=10
white-list=false`;

    const result = parsePropertiesFile(input);
    expect(result).toEqual({
      "accepts-transfers": "false",
      "allow-flight": "false",
      "broadcast-console-to-ops": "true",
      "difficulty": "easy",
      "enable-query": "false",
      "gamemode": "survival",
      "generator-settings": "{}",
      "level-name": "world",
      "level-seed": "",
      "level-type": "minecraft:normal",
      "max-players": "20",
      "max-tick-time": "60000",
      "motd": "A Minecraft Server",
      "online-mode": "true",
      "query.port": "25565",
      "rcon.password": "",
      "rcon.port": "25575",
      "server-ip": "",
      "server-port": "25565",
      "view-distance": "10",
      "white-list": "false",
    });
  });

  test("round-trip with Minecraft properties", () => {
    const original = {
      "server-ip": "",
      "server-port": "25565",
      "level-type": "minecraft:normal",
      "motd": "A Minecraft Server",
      "query.port": "25565",
      "generator-settings": "{}",
      "max-players": "20",
      "online-mode": "true",
    };
    const serialized = serializePropertiesFile(original);
    const parsed = parsePropertiesFile(serialized);
    expect(parsed).toEqual(original);
  });
});

describe("serializePropertiesFile", () => {
  test("serializes simple key-value pairs", () => {
    const input = { key: "value" };
    const result = serializePropertiesFile(input);
    expect(result).toBe("key=value\n");
  });

  test("escapes special characters in keys", () => {
    const input = { "key:with=special ": "value" };
    const result = serializePropertiesFile(input);
    expect(result).toBe("key\\:with\\=special\\ =value\n");
  });

  test("escapes backslashes in values", () => {
    const input = { path: "c:\\wiki\\templates" };
    const result = serializePropertiesFile(input);
    expect(result).toBe("path=c:\\\\wiki\\\\templates\n");
  });

  test("escapes leading whitespace in values", () => {
    const input = { key: " value with leading space" };
    const result = serializePropertiesFile(input);
    expect(result).toBe("key=\\ value with leading space\n");
  });

  test("escapes newlines, carriage returns, and tabs", () => {
    const input = { key: "line1\nline2\rline3\tline4" };
    const result = serializePropertiesFile(input);
    expect(result).toBe("key=line1\\nline2\\rline3\\tline4\n");
  });

  test("handles empty values", () => {
    const input = { empty: "" };
    const result = serializePropertiesFile(input);
    expect(result).toBe("empty=\n");
  });

  test("round-trip: parse and serialize", () => {
    const original = {
      website: "https://en.wikipedia.org/",
      language: "English",
      path: "c:\\wiki\\templates",
      multiline: "This is a value",
      whitespace: " leading space",
    };
    const serialized = serializePropertiesFile(original);
    const parsed = parsePropertiesFile(serialized);
    expect(parsed).toEqual(original);
  });
});
