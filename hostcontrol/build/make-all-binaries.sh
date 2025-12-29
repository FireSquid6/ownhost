#!/usr/bin/env bash

cd "$(dirname "$0")" || exit
cd .. || exit

# Run the bundle script first
echo "Bundling application..."
bun run build/bundle.ts

# Create output directory for binaries
mkdir -p bin

echo ""
echo "Building binaries for all platforms..."

# Linux x64
echo "Building for Linux x64..."
bun build ./dist/index.js --compile --target=bun-linux-x64 --outfile ./bin/hostcontrol-linux-x64

# Linux ARM64
echo "Building for Linux ARM64..."
bun build ./dist/index.js --compile --target=bun-linux-arm64 --outfile ./bin/hostcontrol-linux-arm64

# macOS x64 (Intel)
echo "Building for macOS x64..."
bun build ./dist/index.js --compile --target=bun-darwin-x64 --outfile ./bin/hostcontrol-macos-x64

# macOS ARM64 (Apple Silicon)
echo "Building for macOS ARM64..."
bun build ./dist/index.js --compile --target=bun-darwin-arm64 --outfile ./bin/hostcontrol-macos-arm64

# Windows x64
echo "Building for Windows x64..."
bun build ./dist/index.js --compile --target=bun-windows-x64 --outfile ./bin/hostcontrol-windows-x64.exe

echo ""
echo "All binaries created in: bin/"
echo "  - hostcontrol-linux-x64"
echo "  - hostcontrol-linux-arm64"
echo "  - hostcontrol-macos-x64"
echo "  - hostcontrol-macos-arm64"
echo "  - hostcontrol-windows-x64.exe"
