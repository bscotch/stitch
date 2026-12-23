# Design Notes

How GameMaker IDE and Runtime installs work, as far as the launcher is concerned, and why the launcher works the way it does.

Details are based on experiments and analysis done in November 2026 on Windows 11, using GameMaker IDE versions Beta 2026.100.0.1199 (runtime 2026.100.0.1133), Beta 2024.1400.0.904 and LTS2026 2026.1.0.27, and on Ubuntu 24.04 (x64) with Beta 2026.100.0.1199. GameMaker changes things without notice, so whether or not these results will stay true is anyone's guess!

Each claim is marked with how it was established:

- **[observed]**: seen on disk, in the registry, or in `ui.log`.
- **[experiment]**: from a controlled test, described in [Experiments](#experiments).
- **[package]**: from unpacking GameMaker's installers or runtime modules, without running them.
- **[IL]**: from disassembled IDE code (`Utils.dll`, `IDE.dll`, `OSCore.dll`).
- **[unverified]**: inferred or reported, not confirmed.

## How GameMaker decides where things go

Each channel's IDE has its own name compiled into its "branding" assembly, `GameMaker[-<Channel>].dll`. That name is the `program_dir_name` macro: `GameMakerStudio2`, `GameMakerStudio2-Beta`, `GameMakerStudio2-LTS` or `GameMakerStudio2-LTS2026`. **[observed]**: it's a UTF-16 string in each branding DLL, including copies outside the install dir.

The IDE's own `defaults/default_macros.json` derives every working directory from that name. The paths come from .NET special folders:

| Macro                    | Definition                                     | Windows value                                               |
| ------------------------ | ---------------------------------------------- | ----------------------------------------------------------- |
| `system_directory`       | `${CommonApplicationData}/${program_dir_name}` | `C:\ProgramData\GameMakerStudio2-Beta`                      |
| `system_cache_directory` | `${system_directory}/Cache`                    | `C:\ProgramData\GameMakerStudio2-Beta\Cache`                |
| `local_directory`        | `${ApplicationData}/${program_dir_name}`       | `%APPDATA%\GameMakerStudio2-Beta`                           |
| `temp_directory`         | `${TempPath}/${program_dir_name}`              | (observed: `%LOCALAPPDATA%\GameMakerStudio2-Beta\GMS2TEMP`) |
| `my_projects_directory`  | `${UserProfile}/GameMakerProjects`             | `%USERPROFILE%\GameMakerProjects`                           |

`<system_directory>/default_macros.json` is merged over these defaults, if it exists. Users and tools use it to override `updateURI` (the IDE update feed) and `runtimeURI` (the runtime feed).

Consequences:

- **Where the IDE runs from doesn't matter.** A copy of a Beta IDE anywhere on disk uses the Beta system and user dirs. **[experiment]** An extracted 1199 and a copied 904 both used `GameMakerStudio2-Beta`. So every copy of a channel's IDE shares one runtime cache, one login, and one set of preferences.
- **Every directory can be computed** from `program_dir_name` plus the OS's meaning of the .NET special folders. Nothing needs to be discovered.
- The releases feed's `channels[].userDirSuffix` is the suffix on `program_dir_name`. It applies to the system dir as well as the user dir. Beta and Unstable share `-Beta`.

## Windows layout

| Channel            | Exe / branding DLL                          | Default install dir                                   | `program_dir_name`                        |
| ------------------ | ------------------------------------------- | ----------------------------------------------------- | ----------------------------------------- |
| `monthly`          | `GameMaker.exe/.dll`                        | `C:\Program Files\GameMaker`                          | `GameMakerStudio2`                        |
| `beta`, `unstable` | `GameMaker-Beta.exe/.dll`                   | `C:\Program Files\GameMaker-Beta`                     | `GameMakerStudio2-Beta`                   |
| `lts2022`          | `GameMaker-LTS.exe/.dll`                    | `C:\Program Files\GameMaker-LTS`                      | `GameMakerStudio2-LTS`                    |
| `lts2026`          | `GameMaker-LTS2026.exe/.dll` **[observed]** | **[unverified]** `C:\Program Files\GameMaker-LTS2026` | `GameMakerStudio2-LTS2026` **[observed]** |

Older installs used other dir names, e.g. `GameMaker Studio 2-Beta`, and older exes were named `GameMakerStudio[2][-<Ch>].exe`. The real install location is in the registry ([Installer](#the-official-installer)), not at a fixed path.

### IDE install dir

| Path                              | Notes                                                                                                                                                           |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GameMaker[-<Ch>].exe`            | A launcher stub. **It relaunches itself:** the PID you spawn exits within seconds and a new process running the same exe becomes the real IDE. **[experiment]** |
| `GameMaker[-<Ch>].dll`, `IDE.dll` | Their PE version metadata (`FileVersion`/`ProductVersion`), and the `.exe`'s, is the IDE version. **[observed]**                                                |
| `matching.runtime`                | The paired runtime version, plain text with a trailing space. It's in the installer payload, so it exists before the first boot. **[observed]**                 |
| `defaults/default_macros.json`    | The macro table described above.                                                                                                                                |
| `RoboHelp/helpdocs_keywords.json` | Keywords for the help docs (used by the parser for help links).                                                                                                 |
| `uninstall.exe`                   | Created by the installer, and **not** in the payload.                                                                                                           |

### System dir (`C:\ProgramData\<program_dir_name>`)

| Path                                                  | Notes                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runtime.json`                                        | **Owned by the IDE.** Format: `{"active": "<ver>", "<ver>": "<dir>&<feedUrl>"}`. On every boot the IDE sets `active` to its paired runtime and prunes the list. **[experiment]** Entries without `&…` were written by old Stitch versions. Entries can point into _another_ channel's runtime cache. |
| `runtime_feeds.json`                                  | `[{Key, Value}]`. On boot the IDE makes sure `Master` equals the effective `runtimeURI`, recreating the file if it's empty. **[experiment]** Any other entries only add choices in the IDE's Runtime Feeds preferences.                                                                              |
| `default_macros.json`                                 | User/tool overrides of the IDE's macros. The IDE never creates it.                                                                                                                                                                                                                                   |
| `ui.log` (+ rotated `ui-*.gz`)                        | The IDE log. It records the command-line args, runtime installs, and update checks.                                                                                                                                                                                                                  |
| `Cache/runtimes/runtime-<ver>/`                       | Installed runtimes (details below).                                                                                                                                                                                                                                                                  |
| `Skins/`, `Themes/`, `Dumps/`, `Prefabs/`, `Plugins/` | Not relevant to the launcher.                                                                                                                                                                                                                                                                        |

When the official installer creates this dir, it adds an explicit `BUILTIN\Users` FullControl grant. When the IDE creates it instead (on first boot, if no installer ran), it only has inherited permissions: other Windows users can read and create files there, but not modify the runtime cache. **[observed, experiment G]**

### Runtime dir (`Cache/runtimes/runtime-<ver>/`)

| Path                            | Notes                                                                                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bin/igor/windows/x64/Igor.exe` | The only Igor location in any runtime on this machine, 2022.0 through 2026.100. **[observed]** Older runtimes had `bin/Igor.exe`.                                                         |
| `receipt.json`                  | The installed modules (`base`, `base-module-windows-x64`, `windows`, `windowsYYC`, `operagx`, …), each with its source zip URI and version. This tells which targets a runtime can build. |
| `Windows/x64/Runner.exe`        | The VM runner that `Run` launches.                                                                                                                                                        |
| `GmlSpec.xml`                   | The GML function and constant spec (used by the parser).                                                                                                                                  |
| `BaseProject/`                  | Now only `options/`; there's no template `.yyp` anymore.                                                                                                                                  |

Incomplete runtime dirs exist, e.g. one containing only `download/`, or one with module folders but no Igor. **[observed]** They may be downloads in progress, so a runtime only counts as installed if both Igor and `receipt.json` exist, and these dirs are never deleted.

### User dir (`%APPDATA%\<program_dir_name>`)

| Path                         | Notes                                                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `um.json`                    | The current login. The user subdir name is `<login before '@'>_<userID>`. **[observed]** `username` doesn't match. It also contains tokens: never log or copy it. |
| `<login>_<userID>/`          | Per-user data.                                                                                                                                                    |
| `…/licence.plist`            | Used by Igor (the default for `--lf`).                                                                                                                            |
| `…/devices.json`             | Used by Igor (the default for `--df`).                                                                                                                            |
| `…/local_settings.json`      | Preferences. Includes `machine.Runtime Feeds.Saved Modules Selection` (e.g. `base;windows;windowsYYC`), which controls which modules the IDE downloads.           |
| `unknownUser_unknownUserID/` | Used while logged out.                                                                                                                                            |

**A logged-out `um.json` has no `login` or `userID`.** It only has obfuscated keys (`deviceID`, `rocinante`, `lerxst`, …). **[observed]** on the logged-out Beta and LTS2026 dirs; the logged-in Monthly and LTS2022 ones still have `login` and `userID`.

### Elsewhere

- **Registry**, all under **HKCU** even though the installer runs elevated:
  - `HKCU\SOFTWARE\GameMakerStudio2<suffix>` has `Install_Dir`, the remembered install location, and `Installer Language`.
  - `HKCU\…\Uninstall\GameMakerStudio2<suffix>` has `DisplayVersion` (the installed IDE version) and `UninstallString`. `InstallLocation` is empty.
- **Start Menu:** `C:\ProgramData\Microsoft\Windows\Start Menu\Programs\GameMaker[-<Ch>]\`
- **gmpm packages:** `%USERPROFILE%\gmpm[-beta]\`. GameMaker's package manager uses it for IDE tool packages such as `@gm-tools/project-tool-win-x64`. New IDEs create it.
- **Temp:** `%LOCALAPPDATA%\<program_dir_name>\GMS2TEMP`, deleted when the IDE exits.

## macOS and Linux

Linux was tested on Ubuntu 24.04; see [Linux layout](#linux-layout) for what was confirmed, which takes precedence over this section. Some macOS facts were confirmed on an arm64 Mac running macOS 27 in November 2026 ([Experiments J and K](#experiments)); those are marked **[observed]** or **[experiment]**. The rest come from unpacking the 2026.100.0.1199 `.pkg`/`.deb`, the LTS2026 2026.1.0.27 `.deb`, the 1133 runtime module zips, and package metadata for other channels **[package]**, plus disassembled IDE code **[IL]**. The launcher marks each unconfirmed fact with `TODO(verify)` in the source.

The macro scheme is the same as on Windows: `default_macros.json` is byte-identical, and `program_dir_name` is in the branding `GameMaker.dll`. What differs per OS is the special folders:

| Macro source            | macOS                                                                                                         | Linux                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `CommonApplicationData` | Hardcoded `/Users/Shared` **[IL]** **[observed]**                                                             | Set to `LocalApplicationData` = `$XDG_DATA_HOME` or `~/.local/share` **[IL]** |
| `ApplicationData`       | `~/Library/Application Support` (.NET 8) **[observed]**. The IDE migrates `~/.config/<pdn>` into it. **[IL]** | `$XDG_CONFIG_HOME` or `~/.config` (.NET)                                      |
| `TempPath`              | `/tmp` **[IL]**                                                                                               | `/tmp` **[IL]**                                                               |

| Fact                | macOS                                                                                                                                                                                                                                                                                                                                                                                                                                          | Linux                                                                                                                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Channels available  | All                                                                                                                                                                                                                                                                                                                                                                                                                                            | Only `beta`/`unstable` and `lts2026`                                                                                                                                                                      |
| Install             | `sudo installer -pkg X.pkg -target /`. Installs to `/Applications` only (`relocatable="false"`, needs root). Postinstall **launches the IDE** as the console user with `--runtime <ver>`, unless a `gm_install_vars.sh` with `GM_RESTART=0` sits next to the pkg: the postinstall sources that file (as root), deletes it, and launches only if `GM_RESTART` is unset or `1` **[package]**. Not run, since the launcher never runs installers. | `sudo apt install ./X.deb`. Installs to `/opt/<pkg>/` plus a `.desktop` file and MIME types. Postinst only loads an AppArmor profile. **[package]**                                                       |
| App / package names | Monthly `GameMaker.app` (`com.yoyogames.gms2`); Beta and Unstable `GameMaker Beta.app` (`com.yoyogames.gms2-beta`); LTS2022 `GameMaker LTS.app` (`com.yoyogames.gm-lts`); LTS2026 `GameMaker LTS 2026.app` (`com.yoyogames.gm-lts2026`) **[package]**                                                                                                                                                                                          | `GameMaker-Beta`, `GameMaker-LTS2026` (installed under `/opt/GameMaker-Beta` and `/opt/GameMaker-LTS2026`) **[package]**                                                                                  |
| Pkg file names      | `GameMaker-<ver>.pkg` for **every** channel; only the version (and the package ID inside) tells them apart                                                                                                                                                                                                                                                                                                                                     | Channel in the name                                                                                                                                                                                       |
| Executable          | `Contents/MacOS/GameMaker`, a universal launcher that spawns `Contents/MacOS/{arm64,x86_64}/GameMaker` as a child process                                                                                                                                                                                                                                                                                                                      | `/opt/<pkg>/GameMaker`, a bash wrapper that `cd`s into `{x86_64,aarch64}/` and runs `./GameMaker ${@:1}`. **The arguments are unquoted**, so paths with spaces break, and the `cd` breaks relative paths. |
| Installed version   | `Contents/Info.plist` `CFBundleShortVersionString`, or `pkgutil --pkg-info <id>`                                                                                                                                                                                                                                                                                                                                                               | `dpkg-query -W -f='${Version}' <pkg>`, or the PE version of `<arch>/GameMaker.dll`                                                                                                                        |
| `matching.runtime`  | `Contents/MacOS/<arch>/matching.runtime`                                                                                                                                                                                                                                                                                                                                                                                                       | `/opt/<pkg>/<arch>/matching.runtime`                                                                                                                                                                      |
| System dir (Beta)   | `/Users/Shared/GameMakerStudio2-Beta`                                                                                                                                                                                                                                                                                                                                                                                                          | `~/.local/share/GameMakerStudio2-Beta`                                                                                                                                                                    |
| User dir (Beta)     | `~/Library/Application Support/GameMakerStudio2-Beta`, with `um.json` and the user subdirs **[observed]** (possibly `~/.config/…` on older IDEs)                                                                                                                                                                                                                                                                                               | `~/.config/GameMakerStudio2-Beta`                                                                                                                                                                         |
| Igor                | `<runtime>/bin/igor/osx/{arm64,x64}/Igor` **[package]**. Runtimes installed on an arm64 Mac only have `osx/arm64` **[observed]**.                                                                                                                                                                                                                                                                                                              | `<runtime>/bin/igor/linux/{x64,arm64}/Igor` **[package]**                                                                                                                                                 |
| Coexistence         | One version per channel. Unstable overwrites Beta.                                                                                                                                                                                                                                                                                                                                                                                             | Same                                                                                                                                                                                                      |
| Open a project      | Run `Contents/MacOS/GameMaker /abs/proj.yyp` (the stub passes the path on to `<arch>/GameMaker`), which is what the launcher does. The IDE lists the path under "Command line arguments" and loads the project **[observed]**. `open -a` isn't needed.                                                                                                                                                                                         | `<arch>/GameMaker /abs/proj.yyp` (unverified)                                                                                                                                                             |

How these facts shape the launcher's macOS and Linux support:

- **Cached copies keep the installed shape.** On macOS a cached version holds the `.app` bundle taken from the pkg payload; on Linux it holds the `/opt/<pkg>/` dir taken from the deb. The `.app` name or `<pkg>` name is how the channel (and so `program_dir_name`) is recognized later: `GameMaker LTS 2026.app` and `GameMaker-LTS2026` both mean `-LTS2026`.
- **On macOS, pkgs are extracted with `pkgutil --expand-full`, not 7-Zip.** **[experiment J]**
  - A pkg is a Xar archive containing a `Payload` (a compressed cpio stream). The payload stores each file's extended attributes as AppleDouble data.
  - Those attributes include the per-file code signatures (`com.apple.cs.CodeDirectory`, `CodeRequirements` and `CodeSignature`) of the non-Mach-O files in `Contents/MacOS` (DLLs, JSON, plugins). 7-Zip writes them out as one `._<name>` file per file instead of applying them: 8,186 extra files for 1199. The app's signature then fails `codesign --verify` and `spctl`.
  - Deleting the `._*` files leaves the signatures missing, and `dot_clean -m` removes them without restoring the `com.apple.cs.*` attributes.
  - `pkgutil --expand-full <pkg> <new dir>` is built in, needs no root, and runs no install scripts. It applies the attributes, so the app it produces verifies and is accepted by Gatekeeper as "Notarized Developer ID". The app is at `<dir>/<component>.pkg/Payload/GameMaker <Channel>.app`. It took 7.5 s for 1199.
  - Exec bits are preserved. The extracted files get `com.apple.provenance` but no quarantine attribute.
- **On Linux, the launcher unpacks debs itself.** A deb is an Ar archive containing `data.tar.zst`; see [Linux layout](#linux-layout).
- **On Linux, run `<arch>/GameMaker` directly** with that dir as the working dir, to avoid the wrapper's quoting and `cd` problems.
- **On macOS, the IDE process is a child of the launcher stub.** `Contents/MacOS/GameMaker` starts `<arch>/GameMaker` using a relative path, so `ps -o comm` reports the real IDE as just `arm64/GameMaker`. The launcher resolves such processes to their real executable with `lsof -a -p <pid> -d txt -Fn`, and recognizes them by path prefix within `Contents/MacOS/`. Killing the stub doesn't stop the child, which then keeps running under launchd. **[experiment K]**
- **On macOS, the system dir is world-writable.** The pkg's postinstall `chmod 0777`s `/Users/Shared/<pdn>` and its runtime cache **[package]**, so the launcher does the same when it creates them. On Linux the system dir is under the user's home, so nothing is needed. **[observed]**
- **Don't derive dir names from the Mac installer scripts.** They `chmod` `/Users/Shared/GameMaker-LTS*`, which doesn't match the IDE's `GameMakerStudio2-LTS*`. So after an official LTS2026 install, `/Users/Shared/GameMakerStudio2-LTS2026` stays `0755`, and the IDE works fine; Beta's is `0777` **[observed]**.
- **Pkg signatures are checked with `pkgutil --check-signature`.** For 1199 it reports `signed by a developer certificate issued by Apple for distribution`, `trusted by the Apple notary service`, and a leaf certificate of `Developer ID Installer: YoYo Games Ltd (C9E7J7HL3D)`. The launcher requires an Apple-issued signature with YoYo Games' Team ID `C9E7J7HL3D`, which also signs the runtime's Igor. **[experiment J]**

## Linux layout

Confirmed on Ubuntu 24.04 (x64, X11, NVIDIA) with Beta 2026.100.0.1199, starting from a machine with no GameMaker traces. See [Linux experiments](#linux-experiments).

### The deb

| Fact        | Notes                                                                                                                                                                                                                                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Packages    | `GameMaker-Beta` (Beta and Unstable) and `GameMaker-LTS2026`, `Architecture: all`, `Depends: ffmpeg, zip, unzip, libglu1-mesa, zenity`. **[package]**                                                                                                                                                                                                                           |
| Contents    | `opt/<pkg>/` (the IDE), plus a `.desktop` entry, MIME types for `.yyp`/`.yyz`, and docs under `usr/share`. No symlinks. **[package]**                                                                                                                                                                                                                                           |
| Compression | `data.tar.zst` (zstd). **Ubuntu's own `7zip` package (23.01) can't decompress zstd**, and installs `7z`, not `7zz`. **[observed]**                                                                                                                                                                                                                                              |
| Postinst    | Only writes an AppArmor profile, `profile GameMaker-Beta /opt/GameMaker-Beta/** flags=(unconfined) {}`. A copy outside `/opt` doesn't need it: the IDE and Igor ran fine from Stitch's cache. **[experiment L1]**                                                                                                                                                               |
| IDE dir     | `opt/<pkg>/{x86_64,aarch64}/`, each a self-contained .NET 8 app: `GameMaker` (a native apphost, the real IDE), `GameMaker.dll` (branding; `program_dir_name` is `GameMakerStudio2-Beta`/`GameMakerStudio2-LTS2026` **[observed]**), `matching.runtime` (no trailing space, unlike Windows), `defaults/default_macros.json`, `RoboHelp/helpdocs_keywords.json`. No Chromium/CEF. |
| Wrapper     | `opt/<pkg>/GameMaker` is a bash script: it `cd`s to the arch dir, sets .NET crash-dump env vars (dumps to `~/.local/share/GameMakerDumps`), and runs `./GameMaker ${@:1}` (unquoted). Running the arch binary directly loses nothing that matters. **[package, experiment L2]**                                                                                                 |

**The launcher unpacks debs itself** (`platform/deb.ts`): ar → zstd (Node's built-in `zlib`, Node 22.15+) → tar, keeping only `opt/<pkg>/`. For 1199 the result is byte-for-byte identical to `dpkg-deb -x`, modes included, in about 2.5 s. **[experiment L3]** Node 22.23.5 (CI) and VS Code's Node (24.18 in VS Code 1.140, 24.22 in 1.147) both have zstd.

### Directories

| Dir           | Path                                       | Notes                                                                                                              |
| ------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| System        | `$XDG_DATA_HOME` or `~/.local/share/<pdn>` | `runtime.json`, `runtime_feeds.json`, `ui.log`, `Cache/runtimes/`, as on Windows. **[observed]**                   |
| User          | `$XDG_CONFIG_HOME` or `~/.config/<pdn>`    | `um.json`, `<login>_<userID>/` or `unknownUser_unknownUserID/`, `Cache/GMS2IDE`, `Cache/GMS2CACHE`. **[observed]** |
| Temp          | `/tmp/<pdn>/GMS2TEMP`                      | Also `/tmp/GameMaker/PackageInstalls`. **[observed]**                                                              |
| Other         | `~/gmpm-beta/`, `~/GameMakerProjects/`     | As on Windows. **[observed]**                                                                                      |
| Build staging | `~/GameMakerStudio2/`                      | Igor's Linux builds stage everything here (see [Igor on Linux](#igor-on-linux)).                                   |

### Boot and processes

- **The IDE installs its runtime on boot, logged out**, in about 10 s: modules `base`, `base-module-linux-x64`, `linux` and `operagx` (no YYC by default). **It makes Igor executable itself** (the module zips store no Unix permissions), so the launcher doesn't need to `chmod` anything. **[experiment L1]**
- **The IDE doesn't relaunch itself** on Linux: the spawned PID is the IDE, and `/proc/<pid>/exe` is the arch dir's `GameMaker`. **[experiment L1]**
- **`SIGTERM` closes it** within about 2 s. **[experiment L1]**
- **A project path passed as one argument opens**, spaces included. **[experiment L2]**
- Harmless boot noise: `PlatformNotSupportedException: Access Control List (ACL) APIs…` (Windows-only .NET APIs), and a missing `user_cache_directory/Styles` under the IDE dir.

### Igor on Linux

- The `linux` worker has `Package` (a zip), not `PackageZip`. **[experiment L4]**
- **Building for Linux needs a logged-in user.** Logged out, `Package` fails with `Permission Error : Unable to obtain permission to execute` (reason code `0000002A`), unlike Windows VM builds. **[experiment L4]**
- **Builds are staged in `~/GameMakerStudio2/`**, through the same commands Igor uses for a remote Linux machine, run locally with `/bin/bash -c` (`cp`, `zip`, `unzip`, `chmod`). This dir is shared by every channel and project. **[experiment L4]**
- **`Package`** produced a zip of a native `project` executable plus `assets/` in 3.4 s. **[experiment L4]**
- **`Run` builds an AppImage**: it calls `linuxdeploy --appimage-extract` from the PATH, then runs `linuxdeploy` **inside the Steam runtime** with `unshare -mUprf … chroot <steamrt_sdk_dir>`. The Steam runtime dir comes from the GameMaker preference `machine.Platform Settings.Linux.steamrt_sdk_dir` (default `/opt/steam-runtime`). Without it, `Run` fails with `mount: /opt/steam-runtime/tmp/: mount point does not exist`. The `unshare` itself works under Ubuntu 24.04's `apparmor_restrict_unprivileged_userns=1`. **[experiment L5]**
- **`Run` works with the Steam runtime installed, and the game is Igor's child.** With Beta runtime 2026.100.0.1133, a VM `Compile` and `Run` both worked **while logged out** (unlike `Package`, above). Igor runs the game with `/bin/bash -c "cd ~/GameMakerStudio2/vm/<name> && ./<name>.AppImage --appimage-extract-and-run -debugoutput ~/GameMakerStudio2/debug.log -output ~/GameMakerStudio2/debug.log"`, and the game's output still reaches Igor's stdout. Stopping Igor's process group stops the game. **[observed]**
- **Igor's exit code doesn't follow the game's on Linux.** After `game_end(3)`, Igor printed `###game_end###3` and exited with 0. When the game crashes, Igor prints `... exited with non-zero status (1)` and exits with 1. **[observed]**
- **The runner writes NUL characters** to stdout (lines of just `\0`), so tools like `grep` treat the output as binary. **[observed]**
- **Error formats** (samples in `samples/igor-output/`):
  - Compile errors: `Error : gml_Object_o_init_Step_0(2) : <message>`, with **0-based** line numbers. With `--jsonErrors`, Igor also writes them to stderr as one `{"errors":[{"source","message"}]}` line.
  - Runtime errors: an `ERROR!!! :: ####…` block with `ERROR in action number 1`, `of <Event> for object <object>:`, the message, ` at <frame> (line N) - <code>`, then the stack, one `<frame> (line N) - <code>` per line, innermost first. Their line numbers are 1-based, except that in an anonymous function in an object event they were off (a function on line 3 of a Create event, called on line 5, was reported at line 6 for both).
- **Logged-out `um.json`** has no `login` or `userID` fields, only obfuscated keys, even when an `<login>_<userID>` dir is left over from an earlier login. **[observed]**
- `execute.sh` (copied into the staging dir) runs a command in `xterm`, `gnome-terminal` or `lxterminal`.

### System requirements

Stitch's cached IDEs skip the deb's `Depends`, and Igor's builds need more. `checkSystemRequirements` (in `requirements.ts`) lists them by what they're for, checks them with `dpkg-query`/`apt-cache policy` and the PATH, and generates a sudo install script. Sources: the deb, GameMaker's [Ubuntu guide](https://github.com/YoYoGames/GameMaker-Bugs/wiki/Ubuntu-GMS2), Igor's commands, and `ldd` on a built game.

- **IDE:** `ffmpeg zip unzip libglu1-mesa zenity`.
- **VM runs:** `linuxdeploy` and `appimagetool` (AppImages from GitHub, installed to `/usr/local/bin`), `libfuse2`, the Steam runtime SDK (about 710 MB, unpacked into `/opt/steam-runtime`), and the libraries games link against (`libGL`, `libGLU`, X11 extensions, `libopenal`, `libpulse`, `libcurl-gnutls`).
- **YYC:** `build-essential clang` and the `-dev` packages from GameMaker's guide.
- **Package names vary by release:** on 24.04, `libfuse2` is `libfuse2t64` and `libcurl3-gnutls` is `libcurl3t64-gnutls`; the old names have no install candidate. **[observed]**
- **Deliberately left out:** `pulseaudio` (from GameMaker's guide) would replace PipeWire's PulseAudio server on modern Ubuntu, and games only need the `libpulse0` client; `openssh-server` is only for building from another machine's IDE.

## The official installer

The Windows installer is **NSIS 3.11**, signed by YoYo Games Ltd, and requires admin. **[observed]** 7-Zip can't decompile its script (`BadCmd=13`), so any custom switches are unknown.

- **Switches:** `/S` (silent) and `/D=<dir>`. `/D=` must be the **last** argument and **unquoted**; spaces are fine. **[experiment]**
- **Exit code:** 0 on success. When started with `Start-Process -Wait`, it blocks until the install finishes (38 s for 1199).
- **Remembered location:** without `/D=`, it installs to `HKCU\SOFTWARE\GameMakerStudio2<suffix>\Install_Dir`, i.e. wherever that channel was last installed. **[experiment]**
- **Installing to a different dir** updates the registry and leaves the previous install untouched, so it's orphaned but still works. **[experiment]**
- **Installing to the same dir overlays files.** It doesn't clean the dir first: after installing 904 over 1199, 748 of the 749 files unique to 1199 were still there. **[experiment]** So a channel's install dir can hold a **mix of versions**. Downgrades are allowed.
- **Prerequisites:** the payload includes VC++ redistributables, which run from `$TEMP`. The IDE refuses to start without them, and the branding DLL contains an error message about this. The runtime is detectable via `HKLM\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64`, where `Installed` = 1. **[observed]**
- **Uninstaller:** NSIS uninstallers copy themselves to `%TEMP%` and return immediately. Pass `_?=<install dir>` to run in place and wait.
- **Manual installs** follow the same rules. Users can install any channel anywhere, at any time, which moves `Install_Dir`.

### Extracting the payload instead

`7z x -tNsis <installer> -o<dir> -x!$PLUGINSDIR -x!$TEMP` produces a working IDE dir. **[experiment]**

- It takes about 8 s, needs no admin, and writes nothing to the registry, Program Files, or Start Menu.
- The result is a clean single-version dir that includes `matching.runtime`.
- The extracted 1199 IDE booted normally, logged in, installed its runtime, and opened (offering to upgrade) a project passed on the command line.
- **It needs the _full_ 7-Zip build**: `7z.exe` + `7z.dll` (verified to work on their own). **[experiment]** (macOS uses `pkgutil` and Linux the launcher's own deb unpacker; see [macOS and Linux](#macos-and-linux).) The standalone `7za` build supports none of the formats needed: NSIS, Xar (`.pkg`), Ar (`.deb`) or Cpio. That's true of both the official 26.06 build and the `7zip-bin` npm package, which also bundles an old 21.07.
- **`7z i` lists the supported formats**, under a `Formats:` heading, so a binary's capability can be checked before relying on it.
- On Windows, 7-Zip records its install dir in the registry: `HKCU`/`HKLM\SOFTWARE\7-Zip`, values `Path64` and `Path`. **[observed]**
- **It skips everything the NSIS script does besides copying files.** Nothing missing was observed, but the script is unreadable. The known steps it skips are:
  - installing the VC++ redistributables
  - `.yyp`/`.yyz` file associations in HKLM (they point to whichever channel was installed last)
  - Start Menu shortcuts
  - the registry `Install_Dir` and the uninstall entry
  - creating `C:\ProgramData\<pdn>` with the explicit `BUILTIN\Users` FullControl grant

## Downloadable versions

Only versions listed in GameMaker's RSS feeds (and so in Stitch's v2 releases feed) can still be downloaded. **[experiment, 2026-11-20]**

- The oldest feed entry in each channel still downloads (HTTP 200): LTS2026 2026.0.0.16, LTS2022 2022.0.0.19, Monthly 2023.8.0.98, Beta 2024.1300.0.743, Unstable 2024.1300.0.740.
- Older versions return **403** from `gms.yoyogames.com`, because GameMaker has removed them. Examples: Betas 2024.400 to 2024.1100, 2023.400.0.324, 2022.600.0.147.

So a cached copy of a version that has dropped out of the feeds can't be replaced.

On 2026-11-20 the v2 feed URL itself returned 404, because the site hadn't been deployed with it yet. Until it is, anything that needs the feed fails, while already-cached IDEs keep working.

## Runtimes are installed by the IDE

On boot, during its `CheckingRSS` loading state, the IDE downloads and installs its `matching.runtime` from the effective `runtimeURI` feed, using the user's saved module selection. Then it sets `runtime.json`'s `active`. **[experiment]**

- This took about 10 s for 1199, and it works for extracted and copied IDEs.
- It also worked with `runtime_feeds.json` emptied and the runtime dir deleted.
- **It doesn't require a login.** On a clean-slate LTS2026 boot it installed the runtime while still `unknownUser`, 26 s after launch. **[experiment G]** With no saved module selection, it installed `base`, `windows` and `operagx`, but not YYC.

Runtimes can also be installed with Igor's `runtime Install` command, but that needs an existing working runtime to run Igor from, and has run into license validation errors and Igor bugs in practice.

## Igor

Igor's `--help` exits with code 127 and prints `unknown option "--help"`, followed by the full usage text. Compared with the text the old launcher's types were generated from, runtime 2026.100.0.1133's usage has:

- **Added:**
  - targets `reddit` and `switch2`
  - a `Compile` command for every target
  - commands `windows PackageZipArm64`, `PackageNsisArm64`, `xboxseriesxs DetermineVSVersion`, `android AndroidRun_Command`
  - per-platform `CleanCode`/`CleanGraphics`/`CleanAudio`, `PreGradleStep`, `PreCleanStep`/`PostCleanStep`
  - options `--launch`, `--nb/--nobuild`, `--pf/--prefabs`, `--pt/--projectool`, `--ssdk`, `--mqtt`
- **Removed:** `winuwp`, `xboxone`.
- **`runtime` worker:** `ListInstalled`, `Info`, `Install`, `List`, `Verify`, `FetchLicense`.

Tested with runtime 1133, using `--project --user --runtimePath --runtime=VM --config --verbose --ignorecache --cache --temp --of --tf`. **[experiment D]**

- **`windows PackageZip` works** and produces the zip at `--tf`.
- **`windows Run` works:** it compiles, prints `Run_Start`, and launches `<runtime>\Windows\x64\Runner.exe -game …`. Igor's exit code follows the Runner's.
- **The exit code is the best success signal, but not a perfect one.** Counting `Igor complete.` lines is worse: one failed `PackageZip` printed it twice and then exited 1 after an exception. But an **unknown command exits 0**, after printing `[IGOR] Unknown command: "…" for platform …` and the valid commands. **[experiment L4]**
- **`--tf`'s parent dir must already exist.** Otherwise packaging fails at the last step with `DirectoryNotFoundException`.
- **`--of` needs a file name**, but only its dir is used.
- **Igor won't load a project saved in an older format.** It fails with `A type tag field is required…` for a 2022.600 project. Only the IDE upgrades projects, so a project must be opened and saved in an IDE compatible with the runtime before Igor can build it.
- **Node's `PATH` breaks MSBuild** when passed through to Igor on Windows ([dotnet/msbuild#5726](https://github.com/dotnet/msbuild/issues/5726)), so it's dropped from Igor's environment.
- **On macOS, Igor builds need `COMPlus_ZapDisable=1`.** Without it, the asset compiler that Igor starts intermittently crashes with an `AccessViolationException`, which shows up as Igor dying from `SIGABRT` ([YoYoGames/GameMaker-Bugs#15357](https://github.com/YoYoGames/GameMaker-Bugs/issues/15357)). The IDE sets it for its own builds, so the launcher sets it for every Igor command on macOS, unless it's already set. With runtime 1133 on an arm64 Mac, 3 of 15 builds crashed without it and none of 15 with it. **[experiment, 2026-12-02]**
- **On macOS, `Run` starts the game with `open`, so stopping Igor doesn't stop the game.** The game is a child of launchd, not Igor. **[observed]**
  - **VM:** Igor runs `open -n -a "<runtime>/mac/YoYo Runner.app" --args -game "<Igor out dir>/game.ios" …`, so the game is the runtime's `YoYo Runner.app/Contents/MacOS/Mac_Runner`, shared by every project (runtimes 1133 and 1145).
  - **YYC:** Igor builds `<option_mac_output_dir>/GM_MAC/<project name>/<project name>.app` and runs `open -n -W -a <that app> --args -debugoutput "<dir>/debug.log" -output "<dir>/debug.log" -runTest`. `option_mac_output_dir` is a project option (`~/gamemakerstudio2` by default, and it can differ per config), and the `GM_MAC/` part comes from Igor.
  - The launcher's `stopIgorRunner(project)` stops only that project's games: VM Runners whose command line points into the project's Igor out dir, and executables inside `GM_MAC/<project name>/<project name>.app`, whatever the output dir. The VS Code extension's **Stop Runner** calls it on macOS.

### Hooks (compiler batch files)

Igor runs [scripts with specific names](https://manual.gamemaker.io/monthly/en/Settings/Runner_Details/Compiler_Batch_Files.htm) from the project's folder, and from its extensions' folders. With runtime 2026.100.0.1133 on Linux: **[experiment, 2026-12-23]**

- **Only `pre_project_step` can change the GML of the same build.** Changes to existing included files are also picked up from `post_project_step`, `pre_run_step` and `pre_build_step`.
- **Igor stops when a hook fails**, exiting with 1 after printing `<script> exited with non-zero status (<code>)`. The same message is used for some other failed processes, and for games.
- **A hook's stdout and stderr both go to Igor's stdout**, in no particular order. Where they start is only marked (by a line with the script's path) with `--verbose`.

### How the IDE invokes Igor

The IDE doesn't pass `--cache`, `--temp` or `--of`. It writes a deprecated "options" file and passes only that **[observed, `ui.log`]**:

```
<runtime>/bin/igor/windows/x64/Igor.exe -j=8 -options="%LOCALAPPDATA%\GameMakerStudio2\GMS2TEMP\build.bff" -v -- Windows Run
```

A `build.bff` captured during an IDE build **[experiment E]** is a flat JSON object of strings:

- **Paths:** `projectPath`, `projectDir`, `projectName`, `config`, `runtimeLocation`, `userDir`, `tempFolder`, `outputFolder`, `compile_output_file_name`, `applicationPath` (the IDE's DLL).
- **Prefabs and project tool:** `prefabs`, and `projecttool`, a gmpm package path relative to the IDE.
- **Build settings:** `targetMask` (64 for Windows), `debug`, `verbose`, `useShaders`, plus the debugger and help ports.
- **Pointers to files the IDE generates into its per-project cache:** `macros` (a dump of every expanded macro and .NET special folder), `preferences` (from the user's settings, e.g. the Visual Studio path), `targetOptions` (`{"runtime": "VM"}`) and `steamOptions`.

The IDE's per-project dirs:

- **Cache:** `<AssetCacheFolder>/GMS2CACHE/<first 10 chars of project name>_<hash>/`. Besides the files above, it holds `MainOptions.json`, `PlatformOptions.json`, `ExtensionOptions.json` and per-config folders.
- **Output:** `<TempFolder>/GMS2TEMP/<name>_<another hash>_<VM|YYC>/`.
- **Roots:** the roots are **user preferences** (`machine.General Settings.Paths.IDE.TempFolder` / `AssetCacheFolder` / `IDECacheDirectory` in `local_settings.json`). They default to `%LOCALAPPDATA%\<pdn>` and `%APPDATA%\<pdn>\Cache`, and the IDE appends `GMS2TEMP`/`GMS2CACHE`/`GMS2IDE`.
- **The hashes are deterministic:** the same project got the same name in the Beta and Monthly caches. But they don't match any common hash of the project path (CRC32, FNV, DJB2, MD5/SHA prefixes, Java-style string hash). Users may also enable `DeleteCacheOnQuit`.
- **Login:** the captured build used `userDir` = `unknownUser_unknownUserID`, so local Windows VM builds don't need a logged-in user dir.

## The update prompt

GameMaker checks its channel's IDE feed at boot, and shows "IDE Update Available" when there's a newer version. **[experiment C]**

- **The check happens once, at boot**, about 5 s after launch. **[experiment F]** Removing an override while the IDE was running produced no further checks, and the only code that reads `updateURI` is `RuntimeFeedManager.OnIDELoaded`. **[IL]**
- **A fake `updateURI` on GameMaker's host suppresses the prompt**: the check fails with a 403 and the IDE carries on. **[observed]**
- **What `ui.log` shows** **[observed]**: `Download op:1 file url: <updateURI>`, then about a second later `CheckForIDEUpdates Failed: … (403) Forbidden.` Either line means the IDE has already read `updateURI`. **On Linux no URL is logged**: a failed check logs `DoUpdateDownload exception … (403) Forbidden.`, and a successful one `Update found - got <n> items` / `We do NOT need to update`. **[experiment L2]**
- **The old launcher's version of this hack** wrote a fake URI into every channel's `default_macros.json` on every launch and never restored it. Its `.bk.json` "backups" were made after the fake URI was written, so on this machine every one contained the fake URI and couldn't restore anything. **[observed]** Users' own GameMaker installs then silently stopped checking for updates.

## Why the launcher works the way it does

### It only uses its own cache of extracted IDEs

The launcher keeps one `gamemaker-<version>` dir per IDE version in its own cache, unpacked from the official installer. It never runs installers, and never looks at or touches the user's own installs.

Alternatives considered:

- **Run the installer silently, then copy the install into a cache** (what the old launcher did). It needs admin, moves the user's remembered install location, and overlays files on the previous install, so the copy can be a mix of versions.
- **Use the user's installs directly.** Users can install any channel anywhere, at any time, and only one version per channel can be installed. The launcher could never assume it knew, or caused, the current state.

Extraction avoids all of that, and the user's normal installs keep working alongside Stitch.

### Installers are unpacked natively where possible, otherwise with 7-Zip

On Linux the launcher unpacks debs itself, so Linux users need no extra tools. Ubuntu's own 7-Zip package can't even decompress GameMaker's zstd debs.

Windows installers are NSIS with **solid LZMA** compression **[package]**: Node has no LZMA, and the file list only comes from interpreting the NSIS script, which 7-Zip does. So on Windows 7-Zip is a user-installed dependency. The standalone `7za` builds that could be bundled (including the `7zip-bin` npm package) can't extract any of GameMaker's installer formats. Only the full build can, and it's easy to install with `winget`. Since 7-Zip builds differ, the launcher checks the formats a binary reports (`7z i`) before using it, and checks this before downloading anything.

The platform layers share one interface for this (`findUnpacker`, `unpackInstaller`, and the `UNPACKER_MISSING`/`UNPACKER_INCAPABLE` errors), whatever does the unpacking.

macOS doesn't need 7-Zip either. 7-Zip's extraction of a pkg breaks the app's code signature, and the built-in `pkgutil --expand-full` extracts it correctly ([details](#macos-and-linux)). So the mac platform layer has no `sevenZip` requirement: `findUnpacker` (and so `checkPrerequisites`) reports the built-in unpacker, and the `sevenZipPath` option is ignored.

### A missing VC++ runtime is an error with instructions

Extraction skips the installer's VC++ redistributables, and the IDE won't start without them. Installing them separately would mean running an installer, which the launcher doesn't do. Running the official GameMaker installer once as a normal user install installs them, and doesn't affect Stitch's cached copies. Any machine that has ever had GameMaker installed already has them.

### Paths are computed, not discovered

Every GameMaker dir follows from `program_dir_name` and the OS, so the launcher computes them, and only checks the filesystem to confirm that something exists. The old launcher instead scanned `Program Files` and `ProgramData` for anything named like GameMaker, and regex-scanned binary DLLs for version strings. That was slow and broke whenever GameMaker renamed things. A cached IDE's version is its dir name, and its `program_dir_name` comes from its exe (or app or package) name.

### The paired runtime comes from `matching.runtime` first

For a cached IDE, `matching.runtime` is exactly what the IDE will install on boot, so it beats the releases feed's inferred pairing. The feed is used for versions that aren't cached, and a per-project override (`stitch.config.json`'s `runtimeVersion`) beats both.

### The IDE installs runtimes; the launcher only finds them

The IDE reliably installs its paired runtime on boot, even without a login. Installing runtimes with Igor needs a working "bootstrap" runtime and has license and bug problems. So when a needed runtime is missing, the right fix is to open the project in its IDE once.

### GameMaker's own config files are left alone

The IDE rewrites `runtime.json` and `runtime_feeds.json` on every boot **[experiment C]**, so the old launcher's edits to them (setting the active runtime in every channel, adding extra runtime feeds) had no lasting effect, and could surprise users who looked at their preferences. Igor takes the runtime path directly, so nothing needs to be "active". The only GameMaker file the launcher writes is `default_macros.json`, for the update prompt, with a real backup and restore.

### The update prompt is suppressed briefly, per channel

Cached IDEs are usually older than their channel's latest release, so without suppression they'd show "IDE Update Available" on every boot. Users launching via Stitch launcher have already specified the version they want to be running, so that message is confusing and likely to cause people to do the wrong thing. So suppressing is good!

Because the IDE only checks once at boot, the suppression can be short:

- It only changes the system dir of the channel being launched, and only merges `updateURI`, keeping the user's other overrides (like `runtimeURI`).
- It records the file's exact original state (or its absence) in Stitch's own state dir first, and never overwrites that record while the override is in place.
- It restores the original as soon as `ui.log` shows the boot check, with a 60 s fallback and a restore on exit. So the user's own install of that channel goes without update checks for seconds, not a whole session.
- If the file changed in the meantime, it only undoes its own `updateURI` change.
- Several launches of the same channel share one override, which is restored after the last one's check.
- **Crash recovery is time-based.** Any launch older than 90 s is long past its boot check, so the next launcher call can restore its override whether or not that IDE is still running. That avoids listing processes on every call, which takes about a second on Windows.
- Leftovers from the old launcher (the fake URI without a record, and its useless `.bk.json` files) are removed automatically.

### The IDE's processes are tracked by executable path

The IDE's exe relaunches itself, so the PID that gets spawned isn't the IDE's. The launcher records which processes were already running that executable before the launch, and treats new ones that appear in the following seconds as this launch's. The old launcher also ran the IDE through a shell, so it tracked the shell's process instead. On macOS the tracked processes are the app's stub and its `<arch>/GameMaker` child, which `ps` names by a relative path and the launcher resolves with `lsof` (see [macOS and Linux](#macos-and-linux)).

### Igor gets its own self-cleaning cache

Igor needs `--cache`, `--temp` and `--of` dirs. Sharing the IDE's per-project caches would mean reproducing its unknown hash, user-preference roots, and several IDE-generated files. The old launcher put them in `<project>/tmp/igor`, which users had to gitignore, and which grew without limit. Instead:

- They go in the OS's cache dir (machine-local, outside the project, and treated by OS cleanup tools as disposable), one entry per project: `<projectName>-<first 8 hex chars of sha256(normalized .yyp path)>`.
- An entry is wiped when the project is built with a different runtime than last time, since that runtime's cache is likely invalid anyway, and this stops entries from accumulating data for every runtime ever used.
- Entries unused for 14 days, or whose project is gone, are removed whenever Igor runs. That only reads small metadata files, so it's cheap.

### Cached IDEs are only pruned on request

Cached copies of versions that have dropped out of GameMaker's feeds can't be downloaded again, so the launcher never deletes cached IDEs on its own, and requires explicit confirmation before deleting irreplaceable ones.

### Machine-specific settings are options, not inference

The cache dir (which can grow to many GB: this machine had 10 GB), the downloads dir and the 7-Zip path have sensible defaults, and callers can override them. The VS Code extension passes its settings through. Per-project settings stay in the project (`stitch.config.json` and the `.yyp`).

## Testing

- **Unit tests simulate every OS's layout** with the test-only `os` option and fake dirs under a temp root. They check the cross-OS logic, not real GameMaker behavior.
- **Tests that create files must use `sandboxedOs()`** (in `src/test/helpers.ts`), never the native layout. The mac layout hardcodes the system dir to `/Users/Shared`, so it can't be redirected through `platformEnv`. On 2026-11-24, a test using it wrote fake runtimes into a Mac's real `/Users/Shared/GameMakerStudio2-*` dirs and overwrote `runtime.json` and a runtime's `receipt.json`. Deleting the runtime and booting its IDE repaired it.
- **Windows-layout tests that create files only run on Windows.** On a POSIX host, `path.win32` turns the temp root into a relative, backslash-named path, so they wrote dirs like `\var\folders\…\ProgramData\…` into the package dir.
- **Integration tests are opt-in** (`src/integration.test.ts`): `STITCH_LAUNCHER_INTEGRATION` (runtimes, prerequisites, Igor), `STITCH_LAUNCHER_INTEGRATION_INSTALL` (download and unpack an IDE; on macOS also `codesign --verify`), and `STITCH_LAUNCHER_INTEGRATION_IDE` (open and close a project, checking no IDE process is left). `STITCH_LAUNCHER_IDE_VERSION` picks the IDE.
- **Known problems:**
  - The sample project is saved in the 2022.600 format, which current Igor can't load, so the Igor packaging integration test fails until it's replaced by a project saved in a recent IDE.
  - `igor.test.ts`'s "prunes manually and reports sizes" is flaky (about 1 run in 8 fails its size check). Not investigated yet.

## Open questions

- **macOS, on a real machine:**
  - ~~Does `GM_RESTART=0` stop the Mac post-install launch?~~ Yes, according to the 1199 postinstall script **[package]**. Not run, and irrelevant to the launcher, which never runs installers.
  - ~~Does the IDE install its runtime on a plain boot, without `--runtime`?~~ Yes on Linux, and on macOS: after its paired runtime was deleted, a normal boot of the Beta IDE reinstalled it. **[observed]**
  - ~~Where do `um.json` and the user subdir land on Mac (`~/Library/Application Support` vs `~/.config`)?~~ `~/Library/Application Support/<pdn>`, for Monthly 2024.11 through Beta 2026.200; there's no `~/.config/GameMaker*`. **[observed]**
  - ~~Does Igor need `chmod +x`, or a quarantine fix on Mac?~~ No, at least for runtimes the IDE installed: the arm64 Igor has its exec bit, no quarantine attribute, and a YoYo Games Developer ID signature, and it runs. **[observed]** (The IDE also makes it executable on Linux.)
  - ~~Is the Mac LTS2026 `program_dir_name` really `GameMakerStudio2-LTS2026`?~~ Yes: `GameMaker LTS 2026.app` (2026.1.1.34, `com.yoyogames.gm-lts2026`) writes `/Users/Shared/GameMakerStudio2-LTS2026` and `~/Library/Application Support/GameMakerStudio2-LTS2026`. **[observed]**
  - ~~Do extracted `.app` bundles run, and is there quarantine or permission fallout?~~ They run: `pkgutil`-extracted apps keep their exec bits and a valid signature, have no quarantine attribute **[experiment J]**, and open projects **[experiment K]**.
  - Intel Macs are untested, including Igor's `osx/x64` path. Runtimes installed on an arm64 Mac only contain `osx/arm64`. To check: on an Intel Mac, boot any IDE once and list `<runtime>/bin/igor/osx/`, then run the launcher's integration tests.
  - Is LTS2022's app really `GameMaker LTS.app`? To check without installing: `pkgutil --expand` an LTS2022 Mac pkg and run `lsbom -s` on its `Bom`.
- **Linux:**
  - YYC builds, and the Linux LTS2026 IDE, are untested.
  - ~~Does `Run` work once the Steam runtime is installed, and is the game then a child process Stitch can track?~~ Yes, see [Igor on Linux](#igor-on-linux). **[observed]**
  - Other distros: only Debian-based systems can be checked by `checkSystemRequirements`.
- **Does a CLI project open work when an IDE of the same channel is already running?**
- **The VS Code extension never calls `checkPrerequisites()`**, so a missing 7-Zip (on Windows) is only reported when an install is attempted.
- **VC++ detection:** is the registry key reliable on machines that only have the runtime from another app's installer?

## Experiments

These were run on 2026-11-20. Every GameMaker config file was backed up first and restored afterwards, and the Beta install was restored by re-running the official 2024.1400.3.957 installer.

- **A. Extraction:** 7-Zip extraction of the 1199 installer into a scratch dir, then launching it with a 2022.600 project.
  - It booted normally (logged in) and installed runtime 1133.
  - It offered to upgrade the project.
  - It rewrote `runtime.json` (`active` set to 1133, list pruned).
- **B. Silent install:**
  - `/S /D=C:\GMLauncherTest\GameMaker-Beta` installed 1199 there (38 s) and updated `Install_Dir` and the uninstall key. Program Files' 957 was left in place.
  - Then 904 with `/S` only went to the remembered dir, on top of 1199, leaving 748 stale files.
- **C. Config effects:**
  - Boot with `runtime_feeds.json` set to `[]`, runtime 1133 deleted, and `active` set to 933: the IDE recreated `Master`, reinstalled 1133, and reset `active`.
  - Booting the copied 904 set `active` to 892.
  - With `updateURI` removed, 904 queried `update-win-NuBeta.rss` and showed "IDE Update Available 2026.100.0.1199".
- **D. Igor** with runtime 1133:
  - The 2022.600 sample failed to load (format).
  - A 2024.200 project built with `PackageZip`, once `--tf`'s directory existed, and ran with `Run`.
- **E. `build.bff` capture:** the extracted 1199 IDE ran a scratch project. `build.bff` was copied from `GMS2TEMP` during the build, and its contents are summarized under [How the IDE invokes Igor](#how-the-ide-invokes-igor).
- **F. Update-check timing:**
  - In the same session, the boot check happened about 5 s after launch.
  - After removing `updateURI` while the IDE was running, no further update requests appeared over the rest of the session.
- **G. Clean-slate LTS2026:** extracted 2026.1.0.27 on a machine with no LTS2026 traces (no dirs, no registry), then booted it with no installer run.
  - It created its system, user and local dirs.
  - It installed runtime 2026.1.0.28 as `unknownUser` within 26 s, and wrote `runtime.json` and `runtime_feeds.json` itself.
  - The ProgramData dir it created has only inherited permissions.
- **H. The launcher's install, end to end:** the launcher's integration test downloaded the 1199 installer (194 MB), verified its YoYo Games Authenticode signature, extracted it with 7-Zip into a temp cache, and found the exe and `matching.runtime`, in 19 s.
- **I. The launcher's open, end to end:** the launcher opened a copy of the sample project in a cached 1199, starting from a Beta `default_macros.json` that still had the old launcher's fake URI.
  - It removed the old leftover (keeping the user's `runtimeURI`) and deleted the `.bk.json`.
  - The IDE requested the new fake URI and got a 403, so no prompt.
  - The original file was restored right after that, and `runtime.json` and `runtime_feeds.json` were unchanged.
  - It found the relaunched IDE process and closed it. The whole test took 35 s.
- **J. macOS pkg extraction** (2026-11-25, macOS 27 on arm64, Homebrew 7-Zip 26.06, the 2026.100.0.1199 Beta pkg):
  - 7-Zip (Xar → Payload → cpio) produced `GameMaker Beta.app` with 16,453 files against 8,267 in the official `/Applications` install. The extra 8,186 were `._*` AppleDouble files carrying `com.apple.cs.*` attributes. `codesign --verify --deep --strict` said "code object is not signed at all", and `spctl` rejected it.
  - Deleting the `._*` files, or merging them with `dot_clean -m`, left the app unsigned.
  - `pkgutil --expand-full` produced 8,267 files, with no `._*` files and the `com.apple.cs.*` attributes in place. `codesign` reported "valid on disk", and `spctl` accepted it as "Notarized Developer ID".
  - Exec bits matched the official install (886 executables). `matching.runtime` (`2026.100.0.1133`) and `RoboHelp/helpdocs_keywords.json` were in `Contents/MacOS/<arch>/`.
  - With the launcher switched to `pkgutil`, its install integration test passed in 15 s, including a `codesign --verify` of the extracted app.
- **K. Opening an IDE on macOS** (2026-11-25, the same Mac, a `pkgutil`-extracted 1199 in the real IDE cache, the launcher's IDE integration test):
  - The stub appeared first, and `arm64/GameMaker` appeared as its child about 15 s later on the first launch, and within 3 s on the next one.
  - The extra delay on the first launch of a newly extracted app is probably Gatekeeper's first-launch assessment (unverified).
  - A Monthly IDE was running throughout and wasn't affected.
  - `ui.log` listed the project path under "Command line arguments", then reached `LoadingState: CheckLaunchProject`.
  - With update-prompt suppression on, the IDE requested `update-stitch-disabled.rss`, got a 403, and logged `CheckForIDEUpdates Failed`, about 3 s after its log started. The launcher then removed the `default_macros.json` it had created.
  - Before the `lsof` fix, the launcher only tracked the stub, and killing it left `arm64/GameMaker` running under launchd. After the fix, both were found and closed.

### Linux experiments

Run on 2026-11-25 on Ubuntu 24.04, which had never had GameMaker installed.

- **L1. Clean-slate boot:** the 1199 deb unpacked with `dpkg-deb -x` into a scratch dir (not `/opt`, no AppArmor profile), then `x86_64/GameMaker` run directly.
  - It booted, created the dirs in [Linux layout](#directories), and installed runtime 1133 logged out within about 10 s, making Igor executable.
  - The spawned PID was the IDE. `SIGTERM` closed it in 2 s.
- **L2. The launcher's install and open, end to end:** `installIde` into a scratch cache (native unpacker), then `openProject` on a project whose path contains a space.
  - The IDE got the path as one argument and loaded the project.
  - The update check failed against the fake URI with `DoUpdateDownload exception … (403)`, which the launcher's log pattern didn't match yet, so only the 60 s fallback restored `default_macros.json`. The pattern now includes the Linux lines.
- **L3. Native unpacking:** the launcher's deb unpacker vs `dpkg-deb -x` on the 1199 deb: identical trees, modes, sizes and contents.
- **L4. Igor packaging** with runtime 1133 and the parser sample project (in a path with a space, broken scripts blanked):
  - `PackageZip` exited 0 with "Unknown command"; `Package` logged out failed with the permission error.
  - Logged in, `Package` produced the zip in 3.4 s, staged through `~/GameMakerStudio2/`.
- **L5. Igor `Run`:** failed first on a missing `linuxdeploy`, then (with `linuxdeploy`, `appimagetool` and `libfuse2t64` installed) on the missing Steam runtime, as described in [Igor on Linux](#igor-on-linux).
