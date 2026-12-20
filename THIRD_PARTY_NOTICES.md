# Third-party notices and scope of grant

The root MIT grant covers the maintainer-controlled copyrightable contributions in this repository. It is not a representation of exclusive authorship of every line, does not create rights in third-party material, and does not replace the notices below. See [source provenance](docs/PROVENANCE.md) for historical limits. Only js-yaml is bundled; v0.7.6 removed the unused semver copy, and v0.7.7 adds only maintainer-written code (its `lib/semver-lite.js` range subset is original, not copied from node-semver).

## js-yaml 4.3.2

- File: vendor/js-yaml.mjs, byte-identical to package/dist/js-yaml.mjs in the official npm js-yaml 4.3.2 archive.
- Copyright (C) 2011-2015 by Vitaly Puzrin.
- License: MIT. Original full notice: [vendor/js-yaml.LICENSE](vendor/js-yaml.LICENSE). Keep it when redistributing the vendor file.
- Source: https://github.com/nodeca/js-yaml ; fixed npm artifact: https://registry.npmjs.org/js-yaml/-/js-yaml-4.3.2.tgz .

## Technical references, not claimed as bundled source

KLRSL/dsh-packer (reviewed commit 709b94747413683d717f930b424b395d6d749667, MIT) was reviewed as a related project. A local offline-pack architecture was also a technical reference. The reviewed current business modules did not show identifiable copied business-source blocks in the bounded comparison. Similar ZIP, CRC32, tar and Node/WinForms API patterns alone are not evidence of derivation. This is not a claim that all possible sources were searched or historical authorship was proved.

Node.js, Electron, Windows, PowerShell, WinForms and DSH are external runtimes/platforms; they are not redistributed by this package. No native executable, DLL, .node binary, runtime installer or model is included.
