# Source provenance and license scope

The maintainer reports primarily referring to technical approaches, architectures and implementation ideas, without consciously copying third-party business source. Early records are incomplete. That statement is development background, not proof of ownership.

The release review examined available local 0.1.0–0.4.1 snapshots, current modules/resources, known reference scripts and the related KLRSL/dsh-packer project at commit 709b94747413683d717f930b424b395d6d749667. Bounded code comparison and manual architectural/API review did not identify a specific unlicensed business-source block in the released whitelist. Search failure, a missing initial Git commit, common algorithms or local possession of files are not treated as proof of originality or infringement.

The identifiable bundled third party is js-yaml 4.3.2: vendor/js-yaml.mjs exactly matches its official npm package/dist/js-yaml.mjs, and the original MIT notice is retained. The historical whitelist included no executable, DLL or .node binary. Version 0.5.0 adds a maintainer-built managed Windows launcher; its C# source, manifest and build script are shipped. Windows PowerShell/WPF DLLs and runtimes are not copied into the package. The icon is a small geometric SVG; no contrary third-party marking or identified source was found in the reviewed records.

The root MIT grant applies only to maintainer-controlled copyrightable contributions, not to other rightsholders' contributions or unprotectable methods/ideas. It does not certify every historical origin or claim sole authorship. Third-party notices retain their respective scope. Concrete future provenance claims should be reviewed and corrected rather than dismissed.

This public repository begins with the reviewed snapshot dated 2026-10-24. Historical private data, audit files and old Git histories were not imported. No initial author, earlier commit sequence or creation date is fabricated.

References: [js-yaml](https://github.com/nodeca/js-yaml), [fixed related-project commit](https://github.com/KLRSL/dsh-packer/tree/709b94747413683d717f930b424b395d6d749667), [MIT](https://opensource.org/license/mit), [Copyright Office distinction between methods and expression](https://www.copyright.gov/circs/circ33.pdf), [GitHub licensing documentation](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository).

0.4.2 candidate: new independent-assistant sources were developed for this local revision using Windows/Node API documentation. No additional third-party source, dependency or binary is bundled; existing scoped MIT, original js-yaml notice and early-history disclosure are retained.

0.5.0: the recovery view and console-free managed launcher are maintainer contributions, using the project’s existing visual approach and Windows APIs. They do not incorporate another product’s UI/source. Existing license/provenance limits and all third-party notices remain in force.

0.7.6: the environment backup writer, folder format, credential handling and settings UI were written for this revision using Node/Windows API documentation. The standalone restorer, migration engine and their bundled sources were removed, together with the unused semver copy. No additional third-party source, dependency or binary is bundled.

0.7.7: the credential-filter refinement, coverage audit, Mnemon runtime capture and DSH 0.3.0-rc.4 compatibility changes were written for this revision using public DSH package documentation and the locally installed runtime's public interfaces. An earlier v0.7.7 candidate briefly added a restore engine, restore CLI and SemVer range subset; the same-version release correction removed them entirely, so this revision ships backup-side code only. No additional third-party source, dependency or binary is bundled; js-yaml remains the only vendored third-party library under its original MIT license.

0.8.0: the Agent-readability layer and backup-side fixes were written for this revision. `vendor/semver.mjs` is a generated bundle of the needed range-evaluation subset of node-semver 7.8.5 (MIT), built from the official npm package; the original notice is retained as `vendor/semver.LICENSE`. js-yaml remains the other vendored third-party library. No executable, DLL or .node binary is added.
