{ pkgs }:
let
  inherit (pkgs) lib stdenvNoCC;
  root = ../.;
  workspaces = [ "cli" "common" "proxy" "runtime" "web" ];
  workspaceRoots = map (name: "packages/${name}") workspaces;
  rootFiles = [ "flake.lock" "bun.lock" "package.json" "tsconfig.json" ];
  relative = path: lib.removePrefix "${toString root}/" (toString path);
  filtered = lib.cleanSourceWith {
    src = root;
    filter = path: type:
      let
        rel = relative path;
        name = baseNameOf path;
      in
      if type == "directory" then
        rel == "packages" || builtins.elem rel workspaceRoots || (
          lib.any (dir: lib.hasPrefix "${dir}/" rel) workspaceRoots
          && !lib.hasPrefix "." name
          && !builtins.elem name [ "node_modules" "dist" "coverage" "playground" "result" ]
        )
      else type == "regular" && (
        builtins.elem rel rootFiles || (
          lib.any (dir: lib.hasPrefix "${dir}/" rel) workspaceRoots
          && !lib.hasPrefix "." name
        )
      );
  };
  src = lib.fileset.toSource {
    inherit root;
    fileset = lib.fileset.fromSource filtered;
  };
  manifests = lib.fileset.toSource {
    inherit root;
    fileset = lib.fileset.unions ([ ../bun.lock ../package.json ]
      ++ map (name: root + "/packages/${name}/package.json") workspaces);
  };
  runtimeTools = with pkgs; [ perl restic ];
  bunDeps = stdenvNoCC.mkDerivation {
    name = "ownhost-bun-deps-${builtins.baseNameOf (toString manifests)}";
    src = manifests;
    nativeBuildInputs = with pkgs; [ bun cacert ];
    dontConfigure = true;
    dontBuild = true;
    dontFixup = true;

    installPhase = ''
      runHook preInstall
      export HOME="$TMPDIR/home"
      export BUN_INSTALL_CACHE_DIR="$TMPDIR/bun-cache"
      mkdir -p "$HOME" "$out"
      bun install --frozen-lockfile --linker hoisted --ignore-scripts --no-env-file --no-progress \
        --registry https://registry.npmjs.org
      find . -name node_modules -type d -prune | while IFS= read -r modules; do
        mkdir -p "$out/$(dirname "$modules")"
        mv "$modules" "$out/$modules"
      done
      test -d "$out/node_modules"
      runHook postInstall
    '';

    outputHashMode = "recursive";
    outputHash = (import ./bun-deps-hashes.nix).${stdenvNoCC.hostPlatform.system};
  };
in
stdenvNoCC.mkDerivation {
  pname = "ownhost";
  version = (lib.importJSON ../package.json).version;
  inherit src;
  nativeBuildInputs = with pkgs; [ bun nodejs_24 makeWrapper ];
  dontConfigure = true;
  # Bun appends the standalone bundle to its executable.
  dontStrip = true;
  dontPatchELF = true;

  buildPhase = ''
    runHook preBuild
    export HOME="$TMPDIR/home"
    mkdir -p "$HOME"
    cp -R ${bunDeps}/. .
    chmod -R u+w node_modules
    patchShebangs --build node_modules/vite/bin/vite.js
    ${lib.optionalString stdenvNoCC.hostPlatform.isLinux ''
      export LD_LIBRARY_PATH="${lib.makeLibraryPath [ pkgs.stdenv.cc.cc.lib ]}"
    ''}
    bun run build
    test -s packages/web/dist/index.html
    test "$(find packages/web/dist -type f)" = packages/web/dist/index.html
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    install -Dm755 dist/ownhost "$out/bin/ownhost"
    wrapProgram "$out/bin/ownhost" --prefix PATH : '${lib.makeBinPath runtimeTools}'
    runHook postInstall
  '';

  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    (cd "$TMPDIR" && "$out/bin/ownhost" --help)
    runHook postInstallCheck
  '';

  passthru = { inherit bunDeps runtimeTools; };
  meta.mainProgram = "ownhost";
}
