# MasterGo → Figma

[中文](README.md) · MIT · v0.7.0-beta

Rebuild supported design layers on new Figma pages or the current empty page. Text stays editable, image fills can be replaced and supported shapes remain vectors. Unsupported content is reported. This independent project is unaffiliated with either product.

[Download ZIP](https://github.com/yangshaoqiang/mastergo-to-figma/releases/download/v0.7.0-beta/mastergo-to-figma-v0.7.0-beta.zip) · [Manual setup and sample](#try-the-plugins) · [Batch jobs](#local-queue) · [FAQ](#faq)

## Migrate your first board with an AI agent

### 1. Send this prompt to your agent

```text
Install mastergo-to-figma v0.7.0-beta from https://github.com/yangshaoqiang/mastergo-to-figma.
Check for an existing skill and preserve my settings. Use this agent's installation method and check dependencies.
Verify both plugin versions and tell me which steps require my input in each app.
Test with the sample in a blank test file. Leave my working files untouched.
```

Codex can load the folder from `$CODEX_HOME/skills/` (default `~/.codex/skills/`) after restart. Other skill-capable agents should load the whole folder containing SKILL.md using their own installer. Agents with local command access can [prepare requests and compare screenshots](#agent-interface-and-visual-checks). For chat-only tools, follow [manual setup](#try-the-plugins).

Sign in to both desktop apps and register the development plugins on first use. Pair after starting the local service. Automation depends on local permissions. Try editing text and replacing an image in the [sample](examples/sample.mg.json).

### 2. Replace the links and send this prompt

```text
Use mastergo-to-figma to migrate only the linked board into the specified Figma page.
MasterGo board URL with layer_id — <source link>
Figma page URL with no layers selected — <destination link>
Keep text and vectors editable. Preserve existing content and append to its right.
Stop if placement is unavailable. Read back the layers and report substitutions and unverified items.
```

Start with an empty page. Appending to a populated page requires a host that executes the Figma Plugin API. Check icons, amounts and wrapping after import.

## FAQ

- **Are links enough?** You need source export and destination edit access. If the agent cannot read the source, export a .mg.json with the MasterGo plugin.
- **Can I keep working?** Use other windows during background jobs. Keep both plugins open and avoid editing the two files.
- **Should I retry after a timeout?** Inspect the page and [job status](#diagnostics-and-text-fitting) for pending or completed writes first.
- **Does every layer survive?** Merged paths cannot be split into their original layers. The append route uses measured coordinates and loses auto layout rules.

## Append one board to a populated page

This optional route needs Node 18+, edit access and a host able to execute the Figma Plugin API. Verify the source export and read the destination page name and ordered top-level IDs first.

`node scripts/append.cjs INPUT MASTERGO_URL FIGMA_URL PAGE_NAME ID1,ID2 OUTPUT.json`

Verify the fileKey and pass it and code to the host. The adapter uses measured positions for nested layouts, rich text, rounded corners, one shadow, dividers and inline SVG paths. Auto layout rules are lost. Check merged paths, font substitutions and wrapping. Unsupported images or styles, code over 49,000 characters, requests over 98,000 bytes, name collisions and changed root IDs stop the append. Keep requests private. Bridge plugins require an authorized empty or new page.

### Agent interface and visual checks

Run `node scripts/migrate.cjs < job.json` with actual links, paths, page name and ordered top-level IDs. A prepared request still needs host execution.

```json
{"action":"prepare","input":"board.json","source":"MASTERGO_URL","destination":"FIGMA_PAGE_URL","pageName":"Design","ids":["1:2","1:3"],"output":"request.json"}
```

Compare matching PNG exports at the same scale with `python3 scripts/compare.py before.png after.png` or use `{"action":"compare","source":"before.png","destination":"after.png"}` as job.json. Only comparison needs Python 3 and Pillow (`python3 -m pip install Pillow`). Exit codes are 0 within tolerance, 1 for dimension or region review, and 2 for errors. Font rendering can cause differences. Inspect layers for editability.

Run `node --test tests/*.test.cjs` and `python3 tests/compare_test.py`. Keep optional MG_TEST_BOARD fixtures outside the repository.

## Direct import into the current empty page

Use Node.js 18+ and matching 0.7.0-beta plugins. Substitute your URLs and a new private job directory outside the repository.

```sh
node scripts/setup.cjs
node scripts/bridge.cjs direct ../direct-job 'https://mastergo.com/goto/demo?file=123456789&page_id=2:003&layer_id=5:001' 'https://www.figma.com/design/DemoKey/Demo?node-id=1-2'
node scripts/bridge.cjs serve ../direct-job
```

Open both files and pair each plugin. Open the target page, paste its URL, select 在线写入链接指定的当前空白页 and confirm the file manually when the key is unavailable. Leave this unchecked for batch jobs. A layer_id selects only that subtree and fails closed if missing. Omit it for the whole page. Keep leading zeros. Large transfers use gzip when available.

Use `node scripts/bridge.cjs status ../direct-job` to check progress. Restart serve with the same directory and pair again. Interrupted exports resume. Uncertain writes pause for review. Later batches check top-level IDs and order. Avoid editing the target during import as IDs cannot reveal internal changes.

Before connecting or previewing offline, optionally enter a missing font map such as `{"Source":"Replacement"}`. Check substitutions and audit.aligned for editable boolean icons repositioned to compensate for small uniform operand offsets. Online sampling covers at most one visible root per batch.

## Offline import into an empty page

Export the current page or paste a MasterGo page URL in the page ID field. Save the .mg.json package. In Figma, open the intended empty page, choose the package and select the second destination option. Paste the page URL and click 预览迁移 to preview. Check the file and page names yourself, since the file key may be unavailable. Confirm and click 开始导入. Only one single-page package is accepted in this mode. Frame links, nonempty pages and changed targets are rejected. The page name stays intact. Use new pages for multiple packages or single-board repairs.

No pairing, Node or desktop automation is needed offline. Use manifest.json only in the development menu. Save the structural report and inspect the result visually. STRETCH uses an identity CROP transform to keep the entire image replaceable. Before receiving work, a failed connection or 10-second request timeout unlocks offline controls. Stop both clients and check for pending or partial writes before switching. Never replay a partial import blindly.

## Diagnostics and text fitting

Run `node scripts/setup.cjs` for local resource checks and manifest paths. Verify registration in the client and check both panels for Bridge OSS 0.7.0-beta. Preserve client-generated IDs. If MasterGo reports `table index is out of bounds` before opening the panel, confirm synchronization and obtain permission before refreshing only the current design tab once.

Run `node scripts/bridge.cjs doctor DIR` for service heartbeat age (updated every 10 seconds), previous authenticated requests per file and in-flight batches. Null means unknown. Old handshakes cannot establish current connectivity. Long batches may be quiet. Never replay writes based on silence alone.

Likely single lines are measured in Figma. Simple text can receive tighter spacing, then proportional font reduction up to 10% if needed. Explicit line breaks are skipped. Missing fonts use Noto Sans SC or Inter when available. Check audit.textFit, fontReplacements and reviewItems for uncertain lines, visible masks and crop issues, with source and available destination IDs. Verify visually.

## Try the plugins

Use the desktop apps with development plugins enabled, export access to the source and edit access to the destination. Extract the release to a permanent folder. Import the manifest.json inside each corresponding folder under assets/Bridge through the development plugin menu. If an app requires its own ID, create a local development plugin and use its generated ID in a private copy of the manifest alongside code.js and ui.html.

Run Bridge OSS in a blank Figma file and import [the fixture](examples/sample.mg.json). Expect two pages and five layers. Edit the text and replace an image. To migrate your own selection, export a .mg.json file in MasterGo and import it in Figma. Preview before importing. New pages are the default. Only import trusted packages. The plugin interface is in Chinese.

## Local queue

Install Node.js 18+ for batch mode. No npm packages or AI tools are required. Optionally install the entire directory under $CODEX_HOME/skills/ (default ~/.codex/skills/) and restart Codex. Keep any customized installation separate.

Copy [the plan](examples/plan.example.json) outside the repository to ../my-plan.json. Replace the placeholders with unique source and destination pairs. Use a numeric MasterGo file ID as a string or a URL with a file parameter. Include an existing node-id in the Figma URL for validation. Choose "all" or a list of page IDs. The limit sets the number of top-level nodes per batch.

```sh
node scripts/setup.cjs
node scripts/bridge.cjs batch ../my-job ../my-plan.json
node scripts/bridge.cjs serve ../my-job
```

Setup checks local resources only. The server binds to 127.0.0.1 on port 38471. Open each pair of files and paste each temporary code into its respective plugin. Paste the target link into the Figma plugin as well. **Check the active file yourself.** The file key may be unavailable and node IDs can repeat across files. Keep both plugins open, avoid editing those files and work in another window. There is no desktop control. Clients may still sync designs to their own services. Protect job folders, codes and reports as confidential data.

Check progress in another terminal with `node scripts/bridge.cjs status ../my-job`. Close plugins and stop the server with Ctrl+C before resolving issues. Resume with serve and fresh pairing codes. Interrupted imports require review. Use `node scripts/bridge.cjs resolve ../my-job 0 retry 0` for page index 0 in file index 0 only after confirming no writes. Use empty for confirmed empty source pages and done after manually completing and verifying an entire interrupted page. Partial writes are never rolled back automatically.

Update both plugins and the server together. Keep old jobs with their original tools. Try one complex board first. The importer checks dimensions, transforms, paints, masks and effects. Filtered SVG fallback is blocked when bounds cannot be trusted. Batch jobs sample the largest visible top-level frame per batch or the largest visible non-slice root. The source PNG stays in the private package. The destination PNG is compared in memory. A pixel differs if any premultiplied channel or alpha differs by more than 40/255 at 256 × 256. Over 8% changed pixels or a target preview failure pauses further writes to that file. Overlapping 16 × 16 windows (stride 8) also pause writes above 30% difference. Check audit.visual.local for the worst region and audit.sampleNode for the Figma root ID. Source export failures mark the page failed. Manual imports and batches without visible roots skip visual sampling. Small changes and unsampled layers can escape detection.

For a single-board rebuild, choose one trusted .mg.json in the Figma plugin and enter a unique source root ID from pages[].nodes[].id in the optional repair field. A fresh page is created without merging edits from the previous import. Blank imports the whole package. Inspect the result manually. Supported solid single-path exports recover native shadows or blur and remove duplicate rotation. Nested Boolean positions are corrected and checked. Unknown filters and missing paths require review or a fresh export.

Review reports and inspect the result. Fixed layouts, detached instances, flattened variant relationships and font substitutions are possible. Bitmaps remain bitmaps. Structural checks do not guarantee visual fidelity. Run `node --test tests/*.test.cjs` with the port free. Tests simulate editor APIs and exercise the local server. Real desktop and platform compatibility require separate testing.

### Offline icon and status bar repair

Prefer a fresh native export. For older packages, explicitly pair trusted nodes from the same project and visually confirm matching artwork and colors first. IDs below are illustrative.

```sh
node scripts/recover.cjs old.mg.json native.mg.json fixed.mg.json 1:2=3:4 1:5=3:6
```

Each pair maps an old ID to a native ID. The script checks project name, layer names, tree order, dimensions, visibility, Boolean operations and transforms, allowing different root positions. Group repair targets empty SVGs, masks, repeated paths and transformed Boolean operands. Explicit SVG leaf pairs copy native paths, paints, effects and opacity while retaining target IDs and placement. Structural checks cannot verify artwork or color. Review the report and rebuild a copy using the original board ID in Figma. Inspect at high zoom. Use a new output path and keep packages and reports outside the repository.

## Crop review

Reopen both plugins and use the matching service for new jobs. Older pairing revisions are rejected. Each CROP paint keeps its own normalized matrix when available. MasterGo may omit it. Missing or invalid matrices produce a replaceable FILL and pause the batch for review. The log identifies the source layer, paint location and asset key. audit.crops counts valid matrices and audit.review counts unresolved items, including TILE, STRETCH and nonuniform blur.

After comparing the exact source layer preview with the original asset, run `node scripts/crop.cjs input.mg.json patches.json new.mg.json`. The example below illustrates patches.json. For an unrotated crop, use [width, 0, left] and [0, height, top] normalized to the original image. Keep layer flips separate. Use zero-based indices, field strokes for strokes and an optional run index for text fills. The script requires a unique layer and matching embedded asset and refuses to overwrite files. Rebuild one board on a new page and verify the crop, mask direction and blur.

```json
[{"id":"1:3","field":"fills","index":0,"key":"i0","imageTransform":[[0.6,0,0.2],[0,0.5,0.1]]}]
```
