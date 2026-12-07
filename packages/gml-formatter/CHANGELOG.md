# @bscotch/gml-formatter Changelog

## 1.1.1 (2026-12-07)

### Fixes

- The GML parser and formatter now take their diagnostic levels, the default levels of the optional checks, and the formatting preset names from the Stitch Config package (instead of keeping their own copies).

## 1.1.0 (2026-11-24)

### Features

- Added the (unpublished) @bscotch/gml-formatter package: a safe GML formatter that preserves line breaks, verifies its output against the original tokens, and includes a 'bscotch' preset matching Butterscotch Shenanigans' hand-formatted style.