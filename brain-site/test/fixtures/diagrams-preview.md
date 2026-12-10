# Diagram test page

The brain site kit's test page for diagrams. A preview build adds it, so every pull request shows a flowchart and a
sequence diagram drawn at build time, light and dark, with their source. It is never published.

## A flowchart

```mermaid
flowchart LR
  accTitle: How a diagram reaches the page
  A[Mermaid code in git] --> B{Content gate}
  B -- allowed type --> C[".mmd file"]
  B -- refused --> X[Build fails]
  C --> D[Render job<br>no network]
  D --> E[SVG gate]
  E --> F[Light and dark picture]
  F --> L[Library.Common.Tests.csproj] --> M[Microsoft.Data.Sqlite]
```

## A sequence diagram

```mermaid
sequenceDiagram
  participant G as Gather
  participant R as Render
  participant B as Build
  G->>R: .mmd files and the kit
  Note over R: nobody, no network
  R-->>B: SVG files only
  B->>B: SVG gate, stamp, Quartz
  alt a check fails
    B-->>G: the build stops
  end
```
