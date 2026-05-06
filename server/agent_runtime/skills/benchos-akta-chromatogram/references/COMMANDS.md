# AKTA Chromatogram BenchOS Commands

Use these command patterns when the user wants chromatogram outputs persisted in BenchOS.

## Generate Plot And Data

```json
{"args":["capabilities","install","--name","akta-chromatogram"]}
```

```json
{"args":["exec","--capability","akta-chromatogram","--cwd",".","--","/opt/benchos/shared-skills/benchos-akta-chromatogram/scripts/render_akta_chromatogram.py","--input",".chat-context/sample.res","--output-dir","artifacts/chromatograms/sample","--plot-format","png","--extract","csv"]}
```

## Generate A Zoomed Plot With Injection Zeroing

```json
{"args":["exec","--capability","akta-chromatogram","--cwd",".","--","/opt/benchos/shared-skills/benchos-akta-chromatogram/scripts/render_akta_chromatogram.py","--input",".chat-context/sample.res","--output-dir","artifacts/chromatograms/sample-windowed","--plot-format","pdf","--extract","both","--inject","1","--xmin","100","--xmax","200","--par1","Cond"]}
```

## Read The Manifest

```json
{"args":["workspace","read","artifacts/chromatograms/sample/manifest.json"]}
```

## Attach Generated Files To An Entry

```json
{"args":["api","--method","POST","--path","/api/entries/123/attachments","--file","artifacts/chromatograms/sample/sample.png"]}
```

```json
{"args":["api","--method","POST","--path","/api/entries/123/attachments","--file","artifacts/chromatograms/sample/sample.csv"]}
```

## Append A Summary Block To An Entry

Use the attachment download URL returned by the upload call.

```json
{"args":["api","--method","POST","--path","/api/entries/123/append","--body","{\"appendHtml\":\"<section><h3>AKTA chromatogram</h3><p>Source: sample.res</p><figure><img src=\\\"/api/entries/123/attachments/456/download\\\" alt=\\\"AKTA chromatogram\\\"></figure></section>\"}"]}
```

## Store Structured Chromatogram Metadata On An Entry

1. Read the current entry:

```json
{"args":["api","--method","GET","--path","/api/entries/123"]}
```

2. Write the full entry back with merged metadata. Preserve existing content.

Example metadata shape:

```json
{
  "chromatograms": [
    {
      "sourceFile": ".chat-context/sample.res",
      "manifestPath": "artifacts/chromatograms/sample/manifest.json",
      "outputDir": "artifacts/chromatograms/sample",
      "generatedAt": "2026-03-12T18:30:00Z",
      "entryAttachmentIds": [456, 457]
    }
  ]
}
```

## Attach Generated Files To A Registry Item

```json
{"args":["api","--method","POST","--path","/api/registry/987/attachments","--file","artifacts/chromatograms/sample/sample.pdf"]}
```

## List Existing Entry Attachments

```json
{"args":["api","--method","GET","--path","/api/entries/123/attachments"]}
```
