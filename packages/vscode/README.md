# Stitch for VSCode

Edit your [GameMaker](https://gamemaker.io/en) projects in VSCode! This extension provides Intellisense and other features for GameMaker projects.

**_👀 Watch the [video tutorial](https://www.youtube.com/watch?v=N0wnHauUQjA)! 👀_**

_Read about recent changes in the [changelog](https://github.com/bscotch/stitch/blob/develop/packages/vscode/CHANGELOG.md)._

**Careful!** Stitch is able to make large-scale, irreversible changes to GameMaker projects. Make sure you're using source control!

_Stitch and its logo are trademarks of [Butterscotch Shenanigans](https://www.bscotch.net) (a.k.a. "Bscotch"). Stitch and Bscotch are unaffiliated with GameMaker._

## 🤔 Why?

We've used GameMaker for the entire 12+ year history of [our studio](https://www.bscotch.net). While the GameMaker IDE has been rapidly improving, VSCode is able to improve even faster due to its enormous community, extensions API, and use of popular web technologies. We wanted to take advantage of those things to make our GameMaker development experience as good as possible.

## 💖 Show your support!

There are a lot of ways you can support this project:

- Help keep our studio running by [wishlisting our latest game](https://store.steampowered.com/app/1401730?utm_source=stitch-vscode-readme&utm_term=tools&utm_content=support-cta), Crashlands 2, on Steam.
- Help keep our studio running by [buying any of our games](https://www.bscotch.net/games).
- Submit [bug reports and feature requests](https://github.com/bscotch/stitch/issues)
- [Contribute directly to this project](https://github.com/bscotch/stitch/blob/develop/CONTRIBUTING.md)

## 💡 Features

### 🤖 Intellisense

Stitch provides Intellisense (auto-complete, hovertext, function signature helpers, go-to-definition, find-references, etc) for all built-in and user-defined symbols.

Auto-complete lists first the suggestions you're most likely to want. Among suggestions that match what you've typed equally well, it favors:

- inside a function call's arguments, suggestions whose type matches the parameter's type, e.g. your sprites first for `draw_sprite(`;
- closer scopes: local variables and parameters, then instance variables, then project globals, then built-ins;
- symbols declared or used in the lines just above the cursor;
- symbols declared in the same file, such as the same Script;
- symbols declared in other files you edited in the last few minutes.

Change how much each of these counts, or turn any of them off by setting it to 0, with the `stitch.editing.autocomplete.ranking.*` settings. VS Code can also favor suggestions you picked recently (`editor.suggestSelection: "recentlyUsedByPrefix"`) and words that appear near the cursor (`editor.suggest.localityBonus`).

### 📛 Renaming

Since Stitch knows about all of your project's symbols, it can also rename them for you! Use the hotkey (`F2` by default) or the right-click context menu to "Rename" a symbol. Stitch will auto-rename all references to the symbol, including in JSDoc comments. (Built-in functions and variables can't be renamed.)

Rename assets from the asset tree (`F2` there, too). Stitch updates the code that refers to the asset, and every reference to it in your project's other assets: parent objects, object sprites, room instances, collision events, and so on.

If the asset is a sprite that's imported from a Sprite Source, you can also delete its source (see [Deleting](#%EF%B8%8F-deleting)), so that it isn't later re-imported with its old name.

> ⚠️ Note that it's possible to write GML code where references to the same symbol are not discoverable by static analysis tools like Stitch, so you may need to do some manual cleanup after renaming.

### 🗑️ Deleting

Delete assets, folders (and everything in them), and other things in the asset tree, with the hotkey (`Delete` by default, or `Cmd+Backspace` on Mac) or the right-click context menu. Whatever is selected in the tree is deleted together.

If any of the assets are used by assets that you aren't deleting, whether in code or otherwise, Stitch lists them first. You can then delete everything anyway, or keep the assets that are in use (and the folders containing them). References in other assets are cleaned up where possible, but code that uses a deleted asset isn't changed.

When you delete (or rename) sprites that are imported from your Sprite Sources, Stitch lists the source folders and asks whether to delete those too, since otherwise the sprites would be re-imported. Only what Stitch imports is deleted: the images (and Spine files) directly in those folders, and the folders themselves if there's nothing else in them. Staging folders, collaborators' sources, and whatever your exports were made from are left alone. Sources go to the trash; if that's not possible, Stitch asks before deleting them permanently.

> ⚠️ Other deleted files do not go to the trash, so use version control! As with renaming, some uses of an asset in GML code (such as `asset_get_index("name")`) can't be found by Stitch.

### 🪶 Feather and Type Support

GameMaker includes a type system called "Feather", which Stitch builds upon. Stitch does take a different overall approach and provides some extensions to the Feather type system and additional features that are not currently available in GameMaker.

- **Go to Type Definition:** Stitch implements the "Go To Type Definition" command, letting you quickly get from a variable to e.g. the constructor for its type.
- **Declared types win:** A variable's type is everything that gets assigned to it. For example, a variable assigned both a number and a string has the type `Real|String`. If that's not what you want, use the `@type` JSDoc tag to declare the variable's type, and Stitch will use that instead. (Typescript and JavaScript+JSDoc programmers will be familiar with this approach.)
- **Union Type Support:** Feather technically supports "union" types (e.g. `String|Number`), but with limitations. Stitch tries to provide more robust support for union types, though this is a work in progress.
- **`InstanceType<>`, `ObjectType<>`:** Stitch provides custom "Utility Types" that you can use to get one type from another. For example, `InstanceType<Asset.GMObject.my_object>` evaluates to `Id.Instance.my_object`.
- **`@self` tag for `with` statements:** the `with` statement changes the scope of your code, but Feather does not provide a way to tell it what that scope should be. Stitch allows you to use the `@self` (or `@context`) tag before a `with` statement to specify its context for cases where inference is insufficient:
  ```js
  /// @self Struct.Player
  with (player) {
    // ...
  }
  ```
- **`@self` support for Function types:** Normally the `@self` tag should have its type set to something with-able, like a Struct, Instance, or Object type. Stitch also allows using function types -- if that function is a constructor the constructed type will be used as the context, otherwise the function's context will be used.
  ```js
  /// @self Function.my_func
  function do_stuff() {
    // ...
  }
  ```
- **`@type` tag:** Stitch supports the [JSDoc `@type` tag](https://jsdoc.app/tags-type.html), which allows you to specify the type of a symbol inline in a JSDoc comment. Just use it right before a symbol declaration:
  ```js
  /// @type {Array<String>}
  var strings = [];
  ```
- **`@localvar`, `@globalvar`, `@instancevar`:** Stitch supports custom JSDoc tags for declaring local, global, and instance variables. These are useful for declaring variables that are not otherwise declared in your code, for example dynamically created variables:
  ```js
  /// @globalvar {Array<String>} MY_STRINGS
  var strings = MY_STRINGS; // Stitch will not error on this reference
  ```
- **`@template` tag:** Stitch provides basic generics support through the JSDoc `@template` tag. This feature lets you get more specific inferred return types from functions. It optionally takes a type parameter, which will eventually be used for type-checking. Examples:

  ```js
  /// @template T
  /// @param {T} value
  /// @returns {T}
  function identity(value) {
    return value;
  }
  var str = identity('hello'); // str get type "String"
  var num = identity(42); // num gets type "Real"

  /// @description When this function is called, the return type will be an `Id.Instance` for the same object as the argument.
  /// @template  {Asset.GMObject} T
  /// @param {T} obj
  /// @returns {InstanceType<T>}
  function instance_create(obj) {
    /*...*/
  }
  var inst = instance_create(my_object); // inst gets type "Id.Instance.my_object", assuming my_object is an object ID.
  ```

- **`@mixin`:** Stitch provides the `@mixin` tag to indicate that a function will be called inside of constructor/create contexts in order to add variables to the caller. Any context that calls such a function will have those variables added to its `self`, providing editor support for this pattern:
  ```js
  /// @mixin
  function add_variables() {
    added_variable = 42;
  }
  ```
- **`@see` and `{@link}`:** Link to other symbols with `@see some_function` or an inline `{@link some_function}` (or `{@link some_function|label}`) in any description. Links work with go-to-definition and rename, and broken links are reported.
- **JSDoc Autocompletes:** Stitch autocompletes JSDoc tags (after `@`) and Feather types (inside `{}`), and provides syntax highlighting for them.
- **JSDoc helpers:** Stitch provides snippets for JSDoc tags, and context menus to copy the Feather type of a symbol to your clipboard.

### 🩺 Diagnostics

Stitch checks your code as you type, and reports problems in the editor and in the Problems panel:

- syntax errors;
- undeclared variables and globals;
- calls with too few or too many arguments, and arguments of clearly the wrong type;
- invalid operations, like calling a constructor without `new` or using an undefined enum member;
- JSDoc problems, like unknown types and broken links;
- unused global functions (shown faded out).

Some extra checks are off by default. Turn them on (and choose how severe they are) in the settings:

- `stitch.diagnostics.missingDocs`: global functions, constructors, enums, macros and global variables without doc comments.
- `stitch.diagnostics.mixedOperators`: operators of different precedence mixed without parentheses, like `a || b && c`. GameMaker's operator precedence can vary by platform.
- `stitch.diagnostics.argumentEvaluationOrder`: calls where more than one argument calls a function or has other side effects. GameMaker's argument evaluation order can vary by platform.

You can also change the severity of argument-type problems (`stitch.diagnostics.argumentTypes`), skip diagnostics for whole folders of the asset tree (`stitch.diagnostics.suppressGroups`, or "Suppress Diagnostics" in a folder's context menu), and treat undeclared variables with certain prefixes as declared (`stitch.diagnostics.autoDeclaredGlobalsPatterns`). To share these settings with everyone working on a project (and with `stitch check`), put them in the `diagnostics` section of the project's `stitch.config.json` instead, e.g. `{"diagnostics": {"suppressGroups": ["Libraries/Vendor"], "deprecated": "warning"}}`. Levels set in VSCode take precedence over the project's, and folder and prefix lists are combined.

To silence specific diagnostics, use a comment:

```js
function called_dynamically() {} // @stitch-ignore: unused-function

// @stitch-ignore-next-line: unused-function, missing-docs
function another() {}
```

Leave off the `: ...` part to silence all diagnostics on that line.

### 🧹 Formatting

Stitch can format your GML files (with "Format Document", or on save if you have `editor.formatOnSave` enabled). The formatter only changes whitespace (plus, depending on the style, adding missing semicolons and parentheses around conditions), and never reflows your code: line breaks inside statements stay where you put them. Files with syntax errors are never formatted.

Choose a style with `stitch.gml.format.preset`:

- `bscotch` (the default) normalizes only widely-followed conventions (spacing, semicolons, indentation) and keeps the rest of your hand-formatting, for minimal changes.
- `standard` fully normalizes your code's style.

To turn GML formatting off, set `stitch.gml.format.enable` to `false`.

### 📄 Included Files ("Datafiles")

In addition to GameMaker-specific Asset types, GameMaker allows you to include arbitrary files in your project (a.k.a. "Included Files"). These are found in the `datafiles` folder for your project.

Since the built-in file Explorer view is fully-featured, that's the best place to manage Included Files (rather than trying to recreate all of that functionality in Stitch).

Stitch adds a few features to make it easier to leverage VSCode's built-in stuff:

- On project load, Stitch forces the project's YYP file to mirror the actual files found in the `datafiles` folder.
- Stitch adds a watcher for changes in the `datafiles` folder, re-syncing to ensure the YYP matches any time there is a change.
- The above items make it so you can manage your Included Files right in VSCode's built-in Explorer view, and Stitch will automatically ensure your changes are reflected in the game project.
- Stitch also includes a read-only Included Files tree in the Stitch sidebar. This gives you a quick view of your Included Files so you don't have to go hunting for them in the Explorer view. Clicking a file will open it in VSCode, and the right-click context menu provides a "Reveal in Explorer View" option to take you to that same file in the Explorer view (making it easy to get to where you can manage that file).

### 🎁 Creating assets

Stitch provides some support for creating new assets, but only for a few asset types. For any others, or for additional features, you'll need to use the GameMaker IDE.

You can enforce naming conventions for new assets by adding a `stitch.config.json` file alongside your project's `.yyp` file. VSCode provides autocompletes and hovertext for keys in that file.

The following is a sample config file that ensures new sprites are prefixed with `sp_`, sounds are prefixed with one of `mus_`, `amb_`, or `sfx_`, and also automatically sets new sounds to the appropriate mono/stereo setting based on their names:

```json
{
  "newSpriteRules": {
    "allowedNames": ["^sp_"]
  },
  "newSoundRules": {
    "allowedNames": ["^mus_", "^amb_", "^sfx_"],
    "defaults": {
      "^(mus|amb)_": {
        "mono": false
      },
      "^sfx_ui_": {
        "mono": false
      },
      "^sfx_": {
        "mono": true
      }
    }
  }
}
```

Supported asset types include:

#### Sprites

There are several ways to manage Sprite assets in Stitch:

- Drag-drop external images into a folder to create a new Sprite for each dropped image, named the same as the source file.
- Drag-drop external images onto an existing Sprite to add them as frames.
- Drag-drop frames within a Sprite to organize them relative to each other.
- Use the `"New Sprite..."` context menu option of asset tree folders to create a new Sprite from a _folder of frames_. This also gives you the option to crop and bleed the frames. The frame order will match the alphanumeric sort order of the source images. Beyond that, it doesn't matter what your source image names are!
- Use the `"Replace Frames..."` context menu option of and existing Sprite to force its frames to match a source folder of frames (same idea as `"New Sprite..."`)

#### Sounds

There are several ways to manage Sound assets in Stitch:

- Drag-drop external audio files into a folder to create Sounds for each dropped file. (Sounds matching an existing asset name will be udpated instead of duplicated!)
- Use the `"New Sound..."` context menu option of asset tree folders to create a new Sound from an audio file.

#### Scripts

You can create new Scripts from the context menu of folder items.

#### Objects

You can create new Objects from the context menu of folder items, and you can create new Object events from the context menu of an Object's tree entry (or from the Inspector's "Events" section). This includes collision events: choose "Collision..." and then the other object. Events are listed with the same names as in the GameMaker IDE, like "Draw GUI" or "Collision (o_wall)".

The Inspector in the Stitch sidebar shows the Object whose file you have open: its parent, sprite, events and children. You can change its parent and sprite from there, too.

#### Rooms

You can create new Rooms from the context menu of folder items. In the asset tree, a Room lists its object instances, in creation order. You can add instances (from the Room's context menu, or by dragging Objects onto the Room), remove them, and drag them to change their creation order.

#### Shaders

You can create new Shaders from the context menu of folder items. This will generate `vsh` and `fsh` files with the same default content that the GameMaker IDE provides.

### 🗂️ Texture and audio groups

Your project's `stitch.config.json` file can assign folders in the asset tree to texture groups (for sprites) and audio groups (for sounds). Assignments include subfolders, and the most specific one applies:

```json
{
  "textureGroupAssignments": {
    "Sprites/Interface": "Interface",
    "Sprites/Interface/Icons": "Icons"
  },
  "audioGroupAssignments": {
    "Sounds/Music": "Music"
  }
}
```

Stitch uses these assignments to keep your sprites and sounds in the right groups, creating any groups that don't exist yet:

- Sprites and sounds created with Stitch are put in their assigned groups.
- Others are updated when you open your project, and when they're added, moved, or changed (in Stitch, in GameMaker, by Git, etc). To prevent this, disable the `stitch.groups.autoAssign` setting.
- Assets in folders without an assignment stay in whatever group they're in.
- When you rename or move a folder in Stitch, its assignments follow it.
- Editing the config doesn't move anything into different groups by itself. Click "Apply Assignments" above the assignments in the config file when you're ready.

To assign a folder without editing the config file, use the "Assign Texture Group..." and "Assign Audio Group..." options in its context menu in the asset tree. You can choose an existing group or create a new one.

To update all sprites and sounds at any time, run the command "Stitch: Update Texture & Audio Group Assignments" (also in the project's context menu in the asset tree).

The "Texture Groups" and "Audio Groups" views in the Stitch sidebar show what's in each group:

- First, any sprites or sounds that should be in a different group according to the config. If there are any, use the "Fix Assignments" button to move them into their assigned groups.
- Then those that aren't in an assigned folder.
- Then the folders assigned to the group, each with the sprites or sounds that are in the group because of it. You can find the folder in the asset tree, or edit or delete its assignment, from its context menu.

### 📦 Import assets from other projects

> ⚠️ This feature is experimental!

Stitch provides the "Stitch: Import Assets" command via the palette, which lets you import an asset or a folder of assets from another GameMaker project.

Since Stitch knows about all of your assets and code, it can find what the imported assets depend on: other assets referenced in their files (like an object's parent or sprite), and functions and other assets their code uses. You choose what to do if a dependency is missing from your project: stop the import, import anyway, or import the dependencies too.

### 🔍 Navigating your project

Stitch provides a tree view that mirrors the project resources in the GameMaker IDE. You can open it by clicking the Stitch icon in the Activity Bar. From there you can filter and open resources, add new ones, reorganize things, and so on.

Stitch also provides support for symbol search <kbd><kbd>Ctrl</kbd>+<kbd>T</kbd></kbd> via the command palette, which finds where all of your project's globals are defined. It also finds your assets, the variables of your objects and constructors, and the local variables of the file you're editing, so you can find everything in one place. (See the `stitch.editing.workspaceSymbols.*` settings to change what's included.)

To find functions by the types they work with, right-click a symbol and choose **Stitch: Find Functions That Take This Type** or **Stitch: Find Functions That Return This Type**. Or run **Stitch: Find Functions by Type…** from the command palette and type one (e.g. `Array`, `Asset.GMSprite`, or `Id.Ds*`). Picking one of your functions opens it, and picking a built-in inserts its name.

The Outline view, breadcrumbs and **Go to Symbol in Editor** (<kbd><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd></kbd>) list what each file declares: its functions, constructors and their members, enums, macros, instance variables, `#region`s, and so on. Right-click a function and choose **Show Call Hierarchy** to see what calls it (including Object events and other top-level code) and what it calls.

Finally, the Intellisense features (go-to-definition, find-references, etc) make it easy to navigate the code in your project:

- Go-to-definition on an asset takes you to its main file (e.g. an Object's Create event), and on `event_inherited()` it takes you to the same event in the nearest parent Object that has it.
- With the cursor on a built-in function, <kbd>F12</kbd> opens its page in the GameMaker manual. On a Sprite or Sound, it opens the Sprite Editor or Sound Editor.

### 🖼️ Editing sprites

Opening a (non-Spine) sprite from the asset tree shows it in the Sprite Editor, along with the settings that you can change without needing the GameMaker IDE:

- **Origin:** While this section is open, click or drag on any of the frames to move the origin. (If the "Collision Mask" section is also open, drag the origin itself.) You can also set it by its position or a preset.
- **Speed:** In frames per second, or frames per game frame.
- **Texture Settings:** If your [Stitch config](#️-texture-and-audio-groups) assigns the sprite's texture group, the editor shows (and takes you to) that assignment instead of letting you choose a group. If the sprite is in another group, you can move it to the assigned one.
- **Collision Mask:** Open this section to see the mask on top of the frames. With the "Manual" mode, drag the mask's corners to resize it, or drag the mask itself to move it. "Automatic" and "Precise" masks can only be seen in the GameMaker IDE.

Use the zoom buttons or <kbd><kbd>Ctrl</kbd>+scroll</kbd> to zoom. At 100%, each of a sprite's pixels is one pixel on your screen, regardless of your screen's scaling or VSCode's zoom level. By default each sprite has its own zoom, starting out with one that makes small sprites large enough to work with and large sprites small enough to see. To change that, see the `stitch.sprites.editor.*` settings. For example, to see sprites at the sizes they'll have in your game, set `stitch.sprites.editor.minInitialWidth` and `stitch.sprites.editor.maxInitialWidth` to `0`, or set `stitch.sprites.editor.zoomScope` to `shared` to have all sprites use the same zoom.

### 🔊 Editing sounds

Opening a sound from the asset tree shows it in the Sound Editor, where you can play it and change the settings that GameMaker uses when exporting it:

- **Player:** Shows the sound's waveform. Click or drag on it to move the playhead, or use the arrow keys while it has focus. <kbd>Space</kbd> plays and pauses. The sound plays at its "Volume" setting, so you can hear how that changes it.
- **Attributes:** Volume, compression, and whether OGG files are converted to match the other settings.
- **Target Options:** Channels, sample rate, bit depth, and (for compressed sounds) quality.
- **Audio Group:** Works the same way as the Sprite Editor's texture group: if your [Stitch config](#️-texture-and-audio-groups) assigns the sound's audio group, the editor shows (and takes you to) that assignment instead of letting you choose a group. GameMaker doesn't put streamed sounds in audio groups, so their group is ignored.
- **Export:** The folder that the sound's file goes in, relative to the game's folder. (An audio group's export directory takes priority.)

Settings that don't apply to a sound (like the bit depth of a compressed sound) are disabled, with a note saying why. Quality and export directories require GameMaker 2024.1400 or later.

### 🦋 Syntax highlighting

Stitch provides context-aware "semantic highlighting" for all symbols.

Depending on your VSCode Theme, you may need to enable semantic highlighting to get the full effect. Additionally, you may want to tweak the colors for the different symbol types.

Stitch provides themes that already include semantic highlighting support. Try them out by opening the command palette and searching for "Preferences: Color Theme", then selecting one of the "Stitch" themes.

Here's an example of how you might update your `settings.json`:

```json
{
  //... other settings
  "editor.semanticTokenColorCustomizations": {
    "[Default Dark Modern]": {
      // the theme you're using
      "enabled": true, // enable semantic highlighting
      "rules": {
        "macro": "#A600FF",
        "enum": "#FF0055",
        "enumMember": "#e97400",
        // Instance and struct variables
        "property": "#FF00A5",
        "property.static": "#FFF899",
        "variable.local": "#00FFFF",
        "parameter": "#10c3eb",
        // Built-in variables and constants
        "variable.defaultLibrary": "#58E55A",
        // Your project's global variables
        "variable.global": "#96FF4C",
        // Built-in functions
        "function.defaultLibrary": "#FFB871",
        // Asset identifiers (like sprite IDs)
        "variable.asset": "#d9760c"
      }
    }
  },
  "editor.tokenColorCustomizations": {
    // Regular (non-contextual) syntax highlighting
    "[Default Dark Modern]": {
      "comments": "#7d7d7d",
      "strings": "#FFFF00",
      "numbers": "#FFFF00"
      // etc.
    }
  }
  //... other settings
}
```

### 🎨 Stitch Icon Theme

Stitch provides an Icon Theme based on a subset of [Material Icon Theme](https://github.com/PKief/vscode-material-icon-theme), with support for GameMaker files and common non-GameMaker filetypes.

To use it, use <kbd><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd></kbd> to open the command palette, search for "Preferences: File Icon Theme", then select "Stitch Icons". You can also set it as your default icon theme in your VSCode settings.

### 🚀 Running your project

Hit <kbd>F5</kbd> to run your project, just like you would in the GameMaker IDE. Stitch uses the Runtime version that matches the IDE version your project uses. A terminal will pop up with the output from the GameMaker runtime.

You can choose whether to run via VM or YYC, and which config to use.

Check out Stitch settings to configure how your project is run. In particular:

- `stitch.run.defaultConfig`: Choose a run configuration to use as the default (defaults to "Default"). This will remain the default until you update your Target.
- `stitch.run.defaultCompiler`: Choose whether to use the VM or YYC compiler (defaults to "VM"). This will remain the default until you update your Target.
- `stitch.run.inTerminal`: By default Stitch runs your project in a separate process and logs output in the Stitch Runner Panel. Set this to `true` to run commands in your VSCode terminal instead.

#### 🪝 Running a script before each run

Need to generate files or data first? Put a script named `pre_project_step.sh` (macOS/Linux) and/or `pre_project_step.bat` (Windows) next to your `.yyp`. It runs from the project folder before GameMaker loads the project, so its changes to code and assets are included in that same run. To cancel, exit with a non-zero code: Stitch reports the failure when using the [Runner Panel](#-stitch-runner-panel). GameMaker itself runs these scripts, so they also run when you use its IDE.

#### ⚡ Stitch Runner Panel

If you enable the Stitch Runner Panel (setting `stitch.run.inTerminal` to `false`), Stitch will run your project behind the scenes and output logs to the "Runner" panel in the Stitch sidebar. The advantages to doing this are that you can: (1) avoid some edge cases with the VSCode terminal, (2) get color highlighting, (3) enable clicking stack trace locations to open them in the code.

The main reasons _not_ to use the Stitch runner are: (1) it only keeps the most recent logs (10,000 by default, see the `stitch.runView.maxLogs` setting); (2) it applies styling to logs, so it might not show you the _exact_ contents of your logs.

Anything in your logs with the same name as one of your assets or globals (functions, constructors, macros, etc.) links to its code, and so do the stack traces in error messages.

If the same message is logged multiple times in a row, the Stitch Runner Panel shows it once along with the number of times it was logged.

![Sample of color-highlighted logs in the Stitch Runner.](https://raw.githubusercontent.com/bscotch/stitch/44cbc24acf6c7686611de7ef3619b00b71cba09b/packages/vscode/images/stitch-log-colors.jpg)

GameMaker doesn't have a standard logger format, so if you want color coding of your log messages you'll have to know some regex and CSS, and do a little configuration.

To add color-coding in the Stitch Runner Panel you'll be adding CSS styles and patterns to the Stitch Config file:

1. Create `stitch.config.json` as a sibling of your project's `.yyp` file, if it doesn't already exist.
2. Open `stitch.config.json` in VSCode. If you have this extension running you'll get Intellisense for configuration values!
3. Add the `"gameConsoleStyle"` field if it doesn't already exist.
4. Inside the `"gameConsoleStyle"` object:

- Optionally add a `"base"` style, which will serve as your base styling. For example, `"base": "color:#808080;font-weight:bold;"` would make all text bold and gray by default.
- Optionally add a collection of line-matchers via the `"line"` field. Each log line will be tested against each of these patterns, and the first pattern to match will get used for styling.

Named capture groups can each have their own style.

<details>

<summary>See the settings that provided the color highlighting shown in the screenshot above:</summary>

```jsonc
  // in `stitch.config.json`
  "gameConsoleStyle": {
    "base": "color:#808080;",
    "lines": [
      {
        "pattern" : "^Warning : reference to extension macro",
        "base" : "color:#808080;"
      },
      {
        "pattern" : "^WARNING: Could not find any events",
        "base" : "color:#808080;"
      },
      {
        "pattern" : "^WARNING: Could not find animation",
        "base" : "color:#808080;"
      },
      {
        "pattern" : "^Pause event has been",
        "base" : "color:#4A4A4A;"
      },
      {
        "pattern" : "is cropped, sprites used by Spine must be uncropped$",
        "base" : "color:#808080;"
      },
      {
        "pattern": "\\berror\\b",
        "base": "color: #FF0000; font-weight: bold;"
      },
      {
        "pattern": "\\bwarn(ing)?\\b",
        "base": "color: #FFD900"
      },
      {
        "base": "color: #808080;",
        "description": "Bscotch Echo",
        "pattern": "^(?<entity>(?<struct>struct)|(?<constructor>Struct\\.(?<constructorName>[^|]+))|(?<rumpus>o_rumpus[^|]+)|(?<http>o_http_controller)|(?<object>o_[^|]+))\\|(?<time>[^|]+)\\| (?<message>.*)",
        "styles": {
          "message": "color:white;",
          "constructor" : "color: #4FE2C2",
          "object" : "color: #FF9D00",
          "struct" : "color:cyan",
          "rumpus" : "color:#0095FF",
          "http" : "color:#0095FF"
        }
      }
    ]
  }
```

</details>

### 📝 Opening the correct GameMaker version

Stitch provides context-menu entries and a command palette command (`Stitch: Open in GameMaker`) to open your project in the GameMaker IDE. It will ensure that you're always using the same version of GameMaker to open your projects, even automatically installing the correct version if you don't already have it!

Stitch also provides commands for viewing the GameMaker release notes and setting the GameMaker IDE version to use for the active project (`Stitch: Set GameMaker Version`).

## ⚙️ Supported GameMaker versions

Stitch supports projects that use recent versions of GameMaker, and makes no effort to support older versions.

It may not support _very_ recent versions, since we only add support once we bump the version of GameMaker we're using for our games. We only do that when new versions pass all of our tests -- sometimes that doesn't happen for a while.

Different GameMaker versions may have different features and built-in functions, constants, etc. Stitch gets the built-ins from your project's runtime (its `GmlSpec.xml` files), wherever GameMaker or Stitch installed it. If it can't find the runtime, it uses a recent spec bundled with Stitch instead, which may give you incorrect autocompletes or diagnostics for your version!

If your runtime is installed somewhere unusual (e.g. on a build machine), point Stitch to it with the `stitch.gameMaker.gmlSpecPaths` setting. Each entry can be a `GmlSpec.xml` file, a runtime folder, or a folder of runtimes.

## 📦 Recommended Extensions

The nice thing about being in the VSCode ecosystem is that there are TONS of other great extensions out there! Here are some we recommend to get the most out of using VSCode for your GameMaker projects:

- [Font Preview](https://marketplace.visualstudio.com/items?itemName=ctcuff.font-preview): an interactive preview for your font files, right in VSCode!
- [Change Case](https://marketplace.visualstudio.com/items?itemName=wmaurer.change-case): quickly change the casing of some selected text. Includes all of the common code-casing strategies.
- [Code Spell Checker](https://marketplace.visualstudio.com/items?itemName=streetsidesoftware.code-spell-checker): Exactly what it sounds like! Smart enough to handle spellchecking for code. Best used with a per-project dictionary.
- [TabOut](https://marketplace.visualstudio.com/items?itemName=albert.TabOut): Make keyboard navigation easier with a smarter tab key.
- [vscode-color-picker](https://marketplace.visualstudio.com/items?itemName=AntiAntiSepticeye.vscode-color-picker): Use a color picker to set colors in code instead of typing them out! To get it working in GML, edit its settings to add `"gml"` to the languages list and replace calls to `make_color_rgb` with a new macro: `#macro rgb make_color_rgb`

## 🤔 Tips, Limitations, and Known Issues

To see the current list of known issues and feature requests, check out the [issues page](https://github.com/bscotch/stitch/issues?q=is%3Aopen+is%3Aissue+label%3A%22%3Akeyboard%3A+vscode%22).

- 😕 **Code only**. Stitch leverages VSCode's power for editing _code_, and makes no attempt to provide visual editors for any type of GameMaker asset.
- 😕 **Macro limitations**. Stitch understands macros whose value is a complete expression (like `#macro MAX_HP 100`). Macros that expand to something else, like part of a statement (`#macro IF_DEBUG if DEBUG`), are recognized, but Stitch can't tell what type they are or check how they're used.
- 😕 **One project at a time**. Stitch loads one GameMaker project per VSCode window. Your project doesn't have to be at the root of your workspace: Stitch finds `.yyp` files anywhere in it. If it finds more than one project, it asks which one to load (see `stitch.assets.filters.allowedProjects` to narrow that list down).
- 📝 **Stitch settings**. Stitch provides a number of settings that you can use to customize your experience. You can find them by opening the command palette and searching for "Preferences: Open Settings".
- 🪵 **How to view logs**. If you run into trouble, you can view the extension's logs by opening the Output panel and selecting "Stitch" from the dropdown menu. Logs about code analysis (Intellisense, diagnostics, formatting) are under "Stitch Language Server". These are particularly helpful for providing context when leaving bug reports!
- ⁉️ **Unexpected projects are offered**. Stitch skips prefabs (which GameMaker stores as projects in a project's `prefabs/` folder; set `stitch.projects.includePrefabs` to include them) and any other `.yyp` files inside another project's folder. If you're still offered extra projects, they're likely being discovered inside `node_modules` or other normally-hidden locations. Stitch excludes the same files that your VSCode setup does via the `files.exclude` setting, so if you want to prevent those projects from appearing add their parent folders to your excluded files.
