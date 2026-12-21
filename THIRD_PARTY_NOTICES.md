# Third-party notices and scope of grant

The root MIT grant covers the maintainer-controlled copyrightable contributions in this repository. It is not a representation of exclusive authorship of every line, does not create rights in third-party material, and does not replace the notices below. See [source provenance](docs/PROVENANCE.md) for historical limits. Two third-party libraries are bundled: js-yaml 4.3.2 and a range-evaluation subset of node-semver 7.8.5 (added in v0.8.0). v0.7.7 added only maintainer-written backup-side code.

## js-yaml 4.3.2

- File: vendor/js-yaml.mjs, byte-identical to package/dist/js-yaml.mjs in the official npm js-yaml 4.3.2 archive.
- Copyright (C) 2011-2015 by Vitaly Puzrin.
- License: MIT. Original full notice: [vendor/js-yaml.LICENSE](vendor/js-yaml.LICENSE). Keep it when redistributing the vendor file.
- Source: https://github.com/nodeca/js-yaml ; fixed npm artifact: https://registry.npmjs.org/js-yaml/-/js-yaml-4.3.2.tgz .

## node-semver 7.8.5 (subset)

- File: vendor/semver.mjs (generated bundle of functions/satisfies, valid, compare, prerelease, ranges/valid, classes/semver, classes/range and their internal modules).
- License: MIT (ISC-style dual licensing in the original package; the package ships the MIT text). Original notice: [vendor/semver.LICENSE](vendor/semver.LICENSE). Keep it when redistributing the vendor file.
- Source: https://github.com/npm/node-semver ; npm artifact: semver@7.8.5.

## Technical references, not claimed as bundled source

KLRSL/dsh-packer (reviewed commit 709b94747413683d717f930b424b395d6d749667, MIT) was reviewed as a related project. A local offline-pack architecture was also a technical reference. The reviewed current business modules did not show identifiable copied business-source blocks in the bounded comparison. Similar ZIP, CRC32, tar and Node/WinForms API patterns alone are not evidence of derivation. This is not a claim that all possible sources were searched or historical authorship was proved.

Node.js, Electron, Windows, PowerShell, WinForms and DSH are external runtimes/platforms; they are not redistributed by this package. No native executable, DLL, .node binary, runtime installer or model is included.
