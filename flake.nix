{
  description = "Ownhost Minecraft server management";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = { nixpkgs, ... }:
    let
      forSystems = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];
    in rec {
      packages = forSystems (system:
        let ownhost = import ./nix/package.nix { pkgs = nixpkgs.legacyPackages.${system}; }; in {
          default = ownhost;
          bun-deps = ownhost.bunDeps;
        });

      devShells = forSystems (system:
        let pkgs = nixpkgs.legacyPackages.${system}; in {
          default = pkgs.mkShell {
            packages = packages.${system}.default.runtimeTools ++ (with pkgs; [ bun curl nodejs_24 openssh openssl rclone ]);
          };
        });
    };
}
