# @bscotch/gml-parser

Semantic analysis for GML (GameMaker Language): symbols, types, references and diagnostics for a GameMaker project's code, kept up to date incrementally as files change.

```ts
import { GameMakerProject } from '@bscotch/gamemaker-project';
import {
  analyzeProject,
  fileDiagnostics,
  GmlQueries,
} from '@bscotch/gml-parser';

const project = await GameMakerProject.open('path/to/project');
const analyzer = await analyzeProject(project, { specs: [pathToGmlSpecXml] });
const queries = new GmlQueries(analyzer);

const ref = queries.referenceAt('scripts/Foo/Foo.gml', offset);
const symbol = queries.symbolOf(ref);
const diagnostics = fileDiagnostics(analyzer, 'scripts/Foo/Foo.gml');

// After an edit:
analyzer.setFile(file, newText);
analyzer.analyze(); // Re-checks only what's affected
```

> **Upgrading from v2?** Version 3 is a rewrite, with a different API. It has a similar use case to v2, but what used to be one package in v2 is now split over multiple:
>
> - parsing GML into a lossless syntax tree: [`@bscotch/gml-syntax`](https://www.npmjs.com/package/@bscotch/gml-syntax)
> - reading and changing project files (assets, folders, events, ...): [`@bscotch/gamemaker-project`](https://www.npmjs.com/package/@bscotch/gamemaker-project)
> - formatting: [`@bscotch/gml-formatter`](https://www.npmjs.com/package/@bscotch/gml-formatter)
> - editor features over LSP: [`@bscotch/gml-language-server`](https://www.npmjs.com/package/@bscotch/gml-language-server)
>
> This package adds the semantic analysis layer on top of those (see [Compared with v2](#compared-with-v2)).

## How it works

Analysis is built on the syntax trees from [`@bscotch/gml-syntax`](https://www.npmjs.com/package/@bscotch/gml-syntax). It has four parts:

1. **Natives** (`NativeTable`): the built-in functions, variables, constants, structs and enums, loaded from the runtime's `GmlSpec.xml` files (falling back to one that comes with Stitch if not found, which might not exactly match your project!). The base instance variables (`x`, `sprite_index`, ...) belong to a base shape that every object inherits from.
2. **Declarations** (`declare`): a pure, per-file pass that finds what each file declares, without knowing anything else about the project:
   - global functions, constructors, enums, macros and globals;
   - likely instance variables;
   - function signatures.
3. **Checking** (`Checker`): walks a file against the project's symbol table. It resolves every name, infers types and records the following:
   - references;
   - scopes (for completions);
   - argument ranges (for signature help);
   - diagnostics;
   - _contributions_: the members the file adds to objects, structs and the global scope, with their inferred types;
   - exactly what the check _depended on_.
4. **The analyzer** (`GmlAnalyzer`):
   - keeps the project's symbol table (`ProjectTable`) up to date from the assets and every file's contributions;
   - re-checks only the files whose dependencies changed, until nothing changes.

The same loop handles loading a project and updating it after an edit:

- When many files need checking (e.g. on load), they're all checked against the same table, which is then rebuilt once.
- Otherwise each file's results go into the table as soon as it's checked. Only the members it contributes to are re-derived, along with the shapes related to them by inheritance. A typical edit therefore takes a few milliseconds, even in a large project.

### Design

- **Entities are plain data, linked by stable string ids** (`global/foo`, `obj:o_player/hp`, `struct:Foo/bar`, `fn:foo`). There are no object graphs to keep in sync, so the table can be rebuilt at any time.
- **Types are immutable values** (`{kind: 'Struct', name: 'Foo'}`). Named types are looked up by name when they're used, so a type never goes stale when the declaration it names changes.
- **Declarations are chosen deterministically.** When many places assign the same member, the most definitive one is its declaration. In order of preference:
  1. a Create event, a constructor body, a struct literal, or a doc comment;
  2. the same object's other events;
  3. anywhere else.

  Ties go to the earlier file and position. A variable's type is everything assigned to it, unless it has a declared type.

- **Dependencies are precise.** A file depends on each name it looked up, including failed lookups, in each scope it searched. It also depends on the signatures of functions it called. Symbol types and function return types count only where they affected the result (member access, the function being called, assigned values, returns, `with` targets). An edit therefore re-checks only the files it can actually affect.

## Language semantics

These follow the GameMaker manual's pages on [structs](https://manual.gamemaker.io/lts/en/GameMaker_Language/GML_Overview/Structs.htm), [static structs](https://manual.gamemaker.io/lts/en/GameMaker_Language/GML_Overview/Structs/Static_Structs.htm), [variable scope](https://manual.gamemaker.io/lts/en/GameMaker_Language/GML_Overview/Variables_And_Variable_Scope.htm), [`with`](https://manual.gamemaker.io/lts/en/GameMaker_Language/GML_Overview/Language_Features/with.htm), [`self`](https://manual.gamemaker.io/lts/en/GameMaker_Language/GML_Overview/Instance%20Keywords/self.htm), [`other`](https://manual.gamemaker.io/lts/en/GameMaker_Language/GML_Overview/Instance%20Keywords/other.htm) and [method variables](https://manual.gamemaker.io/lts/en/GameMaker_Language/GML_Overview/Method_Variables.htm).

**Scope**

- Local variables (`var`) belong to the whole event or function, not to a block. They take precedence over instance variables, they're visible inside `with`, and they aren't visible inside nested functions (GML has no closures).
- In a script, function declarations are global unless they're inside another function (even if they're in an `if` block). In a script function, `self` is whatever instance calls it: built-in instance variables resolve, and names assigned there are treated as the caller's variables.
- In an object event, a function declaration is a method of the instance. Function _expressions_ (`f = function () {}`) are bound to the `self` where they're created.
- `with (target)` changes `self` to the target's type (an object, an instance, a struct, `global`, ...). For a target of unknown type, or a generic instance, `self` is "some instance": built-ins resolve and assignments aren't errors.
- `other` is the scope outside the innermost `with`, the colliding instance in a collision event, and the creating scope inside a struct literal. Inside functions and other events it depends on the caller, so it's unknown (and not flagged).

**Objects**

- Variables are inherited from parent objects. A child assigning to a parent's variable uses the parent's declaration rather than shadowing it; assigning a function makes an override.
- Without `event_inherited()` in its Create event, an object doesn't inherit its parent's variables.
- Variables defined in the IDE's object editor (in the object's yy file) are declared, with types from their editor type, and are inherited by children.

**Structs and constructors**

- Struct literal members are declared at the literal. Values are evaluated in the creating scope (so `self` and `other` there refer to it), and functions in a literal are bound to the struct. Shorthand members (`{ a, b }`) use the variables of the same name.
- Constructors create a struct shape. Parent constructors' members are inherited, and the parent's arguments (like parameter defaults) are evaluated in the child constructor, so they can use its parameters.
- Constructors must be called with `new`, and only constructors can be.
- Static variables belong to the function's static struct: in a constructor, they're members of its structs and can be accessed through the constructor (`Thing.count`); in other functions they persist between calls and can be accessed through the function (`counter.count`). `static_get(target)` returns the static struct.
- `method(target, function)` binds the function's `self` to `target`. Calling a `@mixin` function adds the variables it declares to the caller.

**JSDoc and Feather**

- `@param`, `@returns`, `@self`, `@type`, `@template`, `@localvar`, `@instancevar`, `@globalvar`, `@description`, `@deprecated` and `@mixin`.
- `@see` and `{@link}` targets are resolved to symbols (for go-to-definition and rename) and reported if broken.
- Docs attach to the code that follows them, and to a function declaration even across blank lines.

**Types**

Types follow GameMaker's Feather type system, with some extensions. Feather's type system isn't documented, so this is based on how Feather and the GmlSpec files use it.

- Base types: `Any`, `Array`, `Asset`, `Bool`, `Constant`, `Function`, `Id`, `Pointer`, `Real`, `String`, `Struct` and `Undefined`.
- Base types can have _specifiers_ (named subtypes): `Id.Instance`, `Asset.GMObject`, `Asset.GMObject.o_player`, `Id.Instance.o_player`, `Struct.MyStruct`, ...
- Container types can have item types: `Array<Real>`, `Id.DsMap<String>`, `Struct<Real>` (a struct whose values are all `Real`).
- Unions: `Real|String`.
- Stitch extensions:
  - `Enum.MyEnum` and `EnumMember` for enums and their members;
  - `Unknown` (couldn't be inferred) and `Never` (no value, e.g. what a function that always throws returns);
  - generics, with `@template`.
- Doc comments may use any of the spellings Feather accepts (unions with `|`, `,` or `OR`, and items in `<>` or `[]`). Types are shown in one normalized spelling.

**Other**

- Room and instance creation code are analyzed, with the right `self`.
- Enum members' values are computed from literal values (and counting up from the previous member), and shown on hover.

## Diagnostics

`fileDiagnostics(analyzer, fileId, options)` combines diagnostics found while checking, diagnostics that depend on the whole project, and optional checks:

| Code                                                     | Meaning                                                                                                                                                          |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `syntax`                                                 | Syntax errors (from `gml-syntax`)                                                                                                                                |
| `jsdoc`, `jsdoc-mismatch`, `unknown-type`, `broken-link` | Doc comment problems                                                                                                                                             |
| `undeclared-global`, `undeclared-variable`               | Names that aren't declared anywhere                                                                                                                              |
| `missing-argument`, `too-many-arguments`                 | Argument counts. Explicitly omitted arguments (`f(a,,c)`) and trailing commas are allowed.                                                                       |
| `argument-type`                                          | Arguments whose type clearly doesn't match the parameter (e.g. a string where a number is expected). Variables whose possible types include a match are allowed. |
| `unused-function`                                        | Global functions that nothing references                                                                                                                         |
| `global-self`                                            | `self`/`other` referring to the global scope                                                                                                                     |
| `invalid-operation`                                      | E.g. calling a constructor without `new`, dot access on a non-struct, an undefined enum member                                                                   |
| `shadowed-native`                                        | A declaration with the same name as a built-in                                                                                                                   |
| `missing-docs`                                           | _(Off by default)_ Global functions, constructors, enums, macros and variables without doc comments                                                              |
| `mixed-operators`                                        | _(Off by default)_ Operators of different precedence mixed without parentheses. GameMaker's precedence can vary by platform.                                     |
| `argument-evaluation-order`                              | _(Off by default)_ More than one argument has side effects. GameMaker's argument evaluation order can vary by platform.                                          |

Diagnostics can be suppressed with comments, by code or entirely:

```gml
function called_by_pragma() {} // @stitch-ignore: unused-function

// @stitch-ignore-next-line: unused-function, missing-docs
function another() {}
```

## Compared with v2

Version 2 of this package was a single, all-in-one parser and project model. `src/snapshot.test.ts` compares this version's analysis of `samples/project` against a golden snapshot recorded from v2 (`snapshots/project.json`). Every reference resolves to the same declaration, and completions are identical. `node scripts/compare-snapshot.ts` prints the remaining (intended) differences, which include:

- References from doc types (`@param {Struct.Foo}`) cover just the name, which is better for rename.
- Documented-only parameters (for functions that use `argument[n]`) are declared, and appear in signatures but not as variables.
- Methods called from inside `method()` and constructor bodies now resolve, so they get signature help.
- `throw` is treated as the keyword it is.
- `self` and `other` are recorded as references to their object or constructor (for hover and go-to-definition), but marked as not being references by name. So renaming a constructor leaves them alone, where v2 relied on checking each reference's text.

On two large real projects, v2's diagnostics included many false positives. This version reports fewer of most kinds, mainly because of the script-function and `other` semantics above.

## Queries

`GmlQueries` answers editor questions from the analysis results:

- **What's at a position:** `referenceAt`, `symbolOf`, and `hover` (a signature or type, the description, and struct or enum member listings).
- **Navigation:** `definition`, `typeDefinition`, `references`.
- **Finding symbols:** `symbolByPath` finds a global by name, or a member as `Owner.member` (an enum member, an object's instance variable including inherited ones, or a member of the structs a constructor makes). `renameCandidates` finds the symbols with a given name that a file refers to (optionally within a range), e.g. to pick out a local variable.
- **Rename:** `canRename` and `renameEdits` (by position) and `symbolRenameEdits` (by symbol), across files and doc comments. `renameBlocker` says why a symbol can't be renamed: natives, assets, keywords and variables defined in the object editor can't be. `assetRenameEdits` gives the code edits for renaming an asset, after checking that the new name is valid and unused. (The asset's files are renamed separately, e.g. by `GameMakerProject.renameAsset`.) Edits include the text they replace (`oldText`).
- **Completion:** `symbolsInScopeAt`, `structMembersAt`, `docCommentAt`, `typeNames`.
- **Signature help:** `argumentAt`, `parameterFor`, `formatSignature`.
- **Tokens and symbols:** `semanticTokens`, `workspaceSymbols`.
- **Finding functions by type:** `findFunctions({ takes, returns, includeNative })`, using the type patterns above, and `functionTypes` for a function's parameter and return types as text.

## Built-in reference

`specReference.ts` turns `GmlSpec.xml` files (read with `readGmlSpec`) into a searchable reference of GameMaker's built-in functions, variables, constants, enums and structs, for tools that look up built-ins (such as the `stitch docs` commands):

- `referenceEntries(specs)` makes one entry per built-in, with its signature, a short summary, parameters, members and a group (e.g. `array`, `ds_list`, or a constant's type). It works from the same `NativeTable` the analysis uses (pass one in to reuse it), so it includes the natives the parser adds to the specs, and its types and signatures match hover info.
- `searchReference(entries, query)` finds entries by words or by a name pattern (`array_*`), best matches first. `findReferenceEntries` finds them by exact name.
- `formatEntryLine` and `formatEntryDetails` render entries as plain text.
- `searchReference(entries, query, { takes, returns })` keeps only functions whose parameter and return types match those type patterns (see below).

Type patterns (`typeMatchesPattern`) are matched against formatted types, member by member: `Array` matches `Array<Real>`, `Struct` matches `Struct.Foo`, `*` is a wildcard (`Id.Ds*`), and the items of a top-level array match too (`Asset.GMSprite` matches `Array<Asset.GMSprite>`). `Any` only matches `Any` and `*`, so untyped parameters never match a specific type.

## Performance

On two large real projects (about 1,200 and 800 GML files), a full analysis takes about 4.6 s and 3.1 s, including loading the project files. Edits are typically re-analyzed in under 20 ms. Possible future improvements are checking files in worker threads and caching results between sessions.

## Testing

```sh
pnpm test
```

To also analyze real projects, set `GML_ANALYSIS_CORPUS_DIRS` to one or more project folders, separated by the platform path delimiter.
