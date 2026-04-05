import { existsSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import type { AsyncEmptyFallible, Fallible } from "./fallible";
import { err, ok, success } from "./fallible";

interface PlatformInfo {
  os: "linux" | "windows" | "mac";
  arch: "x64" | "aarch64";
}

function detectPlatform(): Fallible<PlatformInfo> {
  let os: "linux" | "windows" | "mac";
  switch (process.platform) {
    case "linux":
      os = "linux";
      break;
    case "darwin":
      os = "mac";
      break;
    case "win32":
      os = "windows";
      break;
    default:
      return err(`Unsupported platform: ${process.platform}`);
  }

  let arch: "x64" | "aarch64";
  switch (process.arch) {
    case "x64":
      arch = "x64";
      break;
    case "arm64":
      arch = "aarch64";
      break;
    default:
      return err(`Unsupported architecture: ${process.arch}`);
  }

  return ok({ os, arch });
}

async function downloadJRE(
  version: 8 | 16 | 17 | 21 | 25,
  platform: PlatformInfo,
  downloadPath: string
): AsyncEmptyFallible {
  const url = `https://api.adoptium.net/v3/binary/latest/${version}/ga/${platform.os}/${platform.arch}/jre/hotspot/normal/eclipse`;

  try {
    const response = await fetch(url, { redirect: "follow" });

    if (!response.ok) {
      return err(
        `Download failed with status ${response.status}: ${response.statusText}`
      );
    }

    const arrayBuffer = await response.arrayBuffer();
    await Bun.write(downloadPath, arrayBuffer);

    return success();
  } catch (e) {
    return err(`Network error during download: ${e}`);
  }
}

async function extractArchive(
  archivePath: string,
  extractTo: string,
  platform: PlatformInfo
): AsyncEmptyFallible {
  try {
    await Bun.$`mkdir -p ${extractTo}`;

    if (platform.os === "windows") {
      await Bun.$`tar -xf ${archivePath} -C ${extractTo}`;
    } else {
      await Bun.$`tar -xzf ${archivePath} -C ${extractTo}`;
    }

    return success();
  } catch (e) {
    return err(`Extraction failed: ${e}`);
  }
}

async function normalizeJREStructure(
  extractedPath: string,
  targetPath: string
): AsyncEmptyFallible {
  try {
    const result = await Bun.$`ls ${extractedPath}`.text();
    const subdirs = result.trim().split("\n").filter((e) => e);

    if (subdirs.length !== 1) {
      return err(
        `Expected single directory in archive, found: ${subdirs.join(", ")}`
      );
    }

    const firstSubdir = subdirs[0];
    if (!firstSubdir) {
      return err("No subdirectory found in extracted archive");
    }

    const jreDir = join(extractedPath, firstSubdir);

    await Bun.$`rm -rf ${targetPath}`.quiet();
    await Bun.$`mv ${jreDir} ${targetPath}`;

    return success();
  } catch (e) {
    return err(`Failed to normalize structure: ${e}`);
  }
}

async function verifyJREInstallation(
  jrePath: string,
  platform: PlatformInfo
): AsyncEmptyFallible {
  const javaBinaryName = platform.os === "windows" ? "java.exe" : "java";
  const javaBinaryPath = join(jrePath, "bin", javaBinaryName);

  if (!existsSync(javaBinaryPath)) {
    return err(`Java binary not found at ${javaBinaryPath}`);
  }

  return success();
}

// should install java versions 8, 16, 17, and 21 to the directories `directory/java-{VERSION}`
export async function reinstallJava(directory: string): AsyncEmptyFallible {
  const [detectedPlatform, platformErr] = detectPlatform();
  if (platformErr || !detectedPlatform) {
    return err(`Platform detection failed: ${platformErr}`);
  }
  const platform: PlatformInfo = detectedPlatform;

  if (!isAbsolute(directory)) {
    return err(`Directory must be absolute path, got: ${directory}`);
  }

  try {
    await Bun.$`mkdir -p ${directory}`;
  } catch (e) {
    return err(`Failed to create directory ${directory}: ${e}`);
  }

  const tempDir = join(directory, ".tmp-java-install");
  try {
    await Bun.$`mkdir -p ${tempDir}`;
  } catch (e) {
    return err(`Failed to create temp directory: ${e}`);
  }

  const versions = [8, 17, 21, 25] as const;
  const downloadResults = await Promise.all(
    versions.map(async (version) => {
      const downloadPath = join(tempDir, `java-${version}.archive`);
      const result = await downloadJRE(version, platform, downloadPath);
      return { version, result, downloadPath };
    })
  );

  for (const { version, result } of downloadResults) {
    const [, downloadErr] = result;
    if (downloadErr) {
      await Bun.$`rm -rf ${tempDir}`.quiet();
      return err(`Failed to download Java ${version}: ${downloadErr}`);
    }
  }

  for (const { version, downloadPath } of downloadResults) {
    const extractPath = join(tempDir, `java-${version}-extracted`);

    const [, extractErr] = await extractArchive(
      downloadPath,
      extractPath,
      platform
    );
    if (extractErr) {
      await Bun.$`rm -rf ${tempDir}`.quiet();
      return err(`Failed to extract Java ${version}: ${extractErr}`);
    }

    const targetPath = join(directory, `java-${version}`);
    const [, normalizeErr] = await normalizeJREStructure(
      extractPath,
      targetPath
    );
    if (normalizeErr) {
      await Bun.$`rm -rf ${tempDir}`.quiet();
      return err(`Failed to normalize Java ${version}: ${normalizeErr}`);
    }

    const [, verifyErr] = await verifyJREInstallation(targetPath, platform);
    if (verifyErr) {
      await Bun.$`rm -rf ${tempDir}`.quiet();
      return err(
        `Java ${version} installation verification failed: ${verifyErr}`
      );
    }
  }

  try {
    await Bun.$`rm -rf ${tempDir}`;
  } catch (e) {
    console.warn(`Warning: Failed to cleanup temp directory: ${e}`);
  }

  return success();
}

export async function createJavaSymlink(
  targetVersion: 8 | 16 | 17 | 21 | 25,
  baseDirectory: string,
  symlinkPath: string
): AsyncEmptyFallible {
  const javaVersionDir = join(baseDirectory, `java-${targetVersion}`);
  console.log(`Symlinking java ${targetVersion} to ${baseDirectory}`);

  if (!existsSync(javaVersionDir)) {
    return err(`Java ${targetVersion} not found at ${javaVersionDir}`);
  }

  const [detectedPlatform, platformErr] = detectPlatform();
  if (platformErr || !detectedPlatform) {
    return err(`Platform detection failed: ${platformErr}`);
  }
  const platform: PlatformInfo = detectedPlatform;

  const javaBinaryName = platform.os === "windows" ? "java.exe" : "java";
  const javaBinaryPath = join(javaVersionDir, "bin", javaBinaryName);

  if (!existsSync(javaBinaryPath)) {
    return err(`Java binary not found at ${javaBinaryPath}`);
  }

  try {
    if (existsSync(symlinkPath)) {
      await Bun.$`rm ${symlinkPath}`;
    }

    await Bun.$`ln -s ${javaBinaryPath} ${symlinkPath}`;

    return success();
  } catch (e) {
    return err(
      `Failed to create symlink (Windows requires admin or Developer Mode): ${e}`
    );
  }
}
