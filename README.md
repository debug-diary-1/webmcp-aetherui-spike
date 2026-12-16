# WebMCP x AetherUI spike

Test page and harness behind the post "WebMCP Registered My Form Without Its Fields".

It checks what Chrome's WebMCP page-side API exposes for forms built from
form-associated custom elements, using `@aetherui-kit/core@0.1.0`.

## Files

- `page.html`: the test page (four forms, one panel container).
- `main.js`: custom elements, the `formToTool` bridge, and the harness (`window.runSpike`).
- `run.mjs`: serves the page, launches a Chrome binary headless with a fresh profile, saves the result as JSON.
- `results/`: raw output per build.

## Run

```sh
npm install
npx esbuild main.js --bundle --format=esm --outfile=bundle.js
node run.mjs "<path to chrome binary>" <label>
node run.mjs "<path to chrome binary>" <label> --no-flag
```

`run.mjs` writes `results/<label>.json`. It enables `chrome://flags/#enable-webmcp-testing`
by seeding `Local State` in a temporary profile. `--no-flag` skips that, as a control.

The harness calls `document.modelContext.getTools()` and `executeTool()` from page
script. No agent, model, or origin trial token is involved.

## Results

| File | Build | Notes |
| --- | --- | --- |
| `chrome-158-installed.json` | Chrome 158.0.8127.108 | First run |
| `cft-159.json`, `cft-160.json` | Chrome for Testing 159.0.8154.59, 160.0.8195.19 | First run |
| `noflag-*.json` | Same three builds | Flag off: `document.modelContext` absent |
| `cft-*-r2.json` | Chrome for Testing 158.0.8127.107, 159, 160 | Adds hand-written form-associated elements and attribute stripping |
| `cft-*-r3.json` | Same as r2 | Bridge result field renamed from `submitted` to `valid`; adds the unknown-argument control and per-element calls |

`main.js` is the r3 version. The first-run and r2 files were produced by earlier
versions of it, so their bridge output uses `submitted`.
