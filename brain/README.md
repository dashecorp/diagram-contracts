---
title: Diagram Contracts project brain
kind: reference
status: draft
owner: lead
describes: [brain/MAP.md, brain/records, brain/references.json, apps/dotnet/src/Library.Commons/Library.Commons.csproj]
---

# Diagram Contracts project brain

The [project map](MAP.md) lists ten project decisions and three project findings. It covers the shared Mermaid contracts, recorded flow comparisons, SQLite database ownership and package pins, the C# project layout, the Node runtime dependency policy, the superseded Java port plan and its successor, the Java app experiment and its result, the original Java duplicate-hold finding, and the J07 worker results.

Browse the records and follow their shared evidence on the [Diagram Contracts Brain site](https://brains.dashecorp.com/diagram-contracts/).

## Follow the SQLite decision

Why pin two SQLite packages? Start at the project record and follow either arrow.

```mermaid
flowchart TD
    decision["Project decision: SQLite pins"]
    declaration["Library.Commons.csproj"]
    review["Shared review: Microsoft.Data.Sqlite 10.0.15"]
    decision -->|declares versions in| declaration
    decision -->|cites dated evidence from| review
    click decision href "https://github.com/dashecorp/diagram-contracts/blob/22c4ba0ae4223a025043d222eadb281c64775545/brain/records/sqlite-pins.md" _blank
    click declaration href "https://github.com/dashecorp/diagram-contracts/blob/22c4ba0ae4223a025043d222eadb281c64775545/apps/dotnet/src/Library.Commons/Library.Commons.csproj" _blank
    click review href "https://github.com/dashecorp/shared-engineering-brain/blob/9530c22d00d221385a880ef64d70fc0b65f5d4fd/records/tool/nuget/microsoft.data.sqlite/10.0.15.md" _blank
```

[Read the project decision](records/sqlite-pins.md) · [See the package pins](../apps/dotnet/src/Library.Commons/Library.Commons.csproj) · [Open the shared review](https://github.com/dashecorp/shared-engineering-brain/blob/9530c22d00d221385a880ef64d70fc0b65f5d4fd/records/tool/nuget/microsoft.data.sqlite/10.0.15.md)

The SQLite, J07 and Java result records use `shared_reference` to name a public brain and record ID. A reference of the form `<alias>:<id>` resolves to `records/<id>.md` in the repository and revision that [references.json](references.json) names for the alias. The checker reads the target map at that revision, opens each mapped record, and compares its own ID. The v0.1 starter checks local IDs in `links`.

From the repository root, clone the public evidence once and run the check with Python 3 and Git. The check reads pinned Git objects and works offline after cloning.

```sh
git clone --bare https://github.com/dashecorp/shared-engineering-brain.git ../engineering-evidence.git
python3 scripts/check-brain.py ../engineering-evidence.git
```

Add `--require-current-release` to also compare the pin with the latest release. Pull requests check the pinned revision only; a weekly workflow checks for a newer release. [How the pin is bumped](../docs/verification/README.md#the-shared-brain-pin)
