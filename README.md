# ModelForge

Design your own commercially usable 3D-printing models with Claude, with a live 3D preview,
parameter sliders, version history and export for the **Bambu Lab X2D**.

> The user interface and Claude's replies are available in German (default) and Romanian; each user picks their
> language under *Options → Settings* ("Optionen → Einstellungen"). The [NAS installation guide](deploy/DEPLOY.md) is in German.
> Where this README names something in the UI, the German label is given in parentheses.

> [!WARNING]
> **ModelForge is built for a trusted home network. Do not expose it to the internet.** Users sign in by
> picking their name; there are no passwords. Anyone who can reach the server can open and change all
> projects and send jobs to Claude through your account.

- **Left:** conversation with Claude, OpenSCAD code, files and briefing
- **Center:** freely rotatable 3D model on the X2D print bed with dimensions and a version bar; every intermediate version appears live
- **Right:** sliders and print check (build volume, overhangs, volume, estimated filament), parts and provenance; can be shown or hidden
- **Ctrl+K** opens the search: open a model, start a tool, or go to usage, storage, fonts, users and settings
- Claude writes **parametric OpenSCAD code**, has it rendered, checks the images itself and makes corrections
- **Sliders** change dimensions instantly in the browser, without Claude and without using your subscription quota
- **Sliders on the model** ("Regler im Modell", the rightmost button above the 3D view): each slider is test-adjusted in the background; numbered markers on the model and on the sliders show what it changes, with the affected surfaces in yellow and the model at the test value in orange
- **Point at a spot** ("Stelle zeigen", the pin button above the 3D view): click up to five places on the model and tell Claude in the conversation what should change there, for example "a 5 mm hole at 1"
- **Export** (generated in the browser): 3MF (multi-part for multicolor models, with a filament assignable to each part), STL, SCAD, or all parts as a ZIP
- **Separate print objects** (e.g. box + lid) are automatically arranged on one or more plates (with preview) and written to the 3MF as individual objects
- **Library** with thumbnails, search, tags and status (draft → test print → approved → on sale)
- **Multiple users** and a provenance record for each project (who requested what and when, all versions)
- **File import** (from the library or Ctrl+K, or by drag and drop): turns an existing STL/3MF into a new model.
  Version 1 embeds the file via `import()`, with sliders for scaling, tilting, rotating, mirroring and cutting off
  the bottom. 3MF projects from Bambu Studio keep their objects and parts with filament colors (modifiers are
  skipped, painted colors are not carried over). Claude then modifies the mesh on request (holes, text, shortening …).
  By default, an STL/3MF uploaded to an **existing model** is added as a separate print object with its own slider
  group, rendered right away and saved as a new version. If not everything fits on one bed, the app distributes the
  objects across additional plates. Alternatively, the file can be stored as a reference only
- **Upload your own files** (STL/3MF, including from Bambu Studio) as a template to rebuild or to modify directly via `import()`; third-party files are marked as "private use only". SVG graphics can be embedded as 2D shapes. Photos (JPEG/PNG/WebP, scaled down in the browser to at most 1568 px) serve as visual references for Claude
- **Tools** that work without a Claude job: name sign, 3D name, sorting tray, Gridfinity, lithophane, seasonal and
  occasion motifs, lantern (a square shade for LED tea lights with pegs for the frame), light sign (lettering as a
  light box for an LED strip), text illusion (two words in one piece of lettering, depending on the viewing angle)
  and card game insert (compartments for card stacks and tokens, with a lid). Results can be saved as a model
- **Usage:** tokens and API-equivalent cost per job, per model and per month/user, plus subscription utilization (5-hour and weekly quotas)

## How it works

```
 PC / Mac (browser)                          Server (NAS or PC)
 React UI + 3D viewer             ◄────►     Fastify  ─  sign-in, projects, versions
 OpenSCAD as WebAssembly                     Claude Agent SDK → Claude (your subscription)
   renders code → STL, images                MariaDB / SQLite + folder with all files
```

Claude's main tool is `render_model`. The server sends the code to the open browser, which renders it with
OpenSCAD (WebAssembly, Manifold backend), displays it in the viewer and returns the dimensions along with
rendered views, including cross-sections that show wall thicknesses and cavities. Claude looks at the images and refines the model. Every successful version is saved
automatically. Claude can also view uploaded reference files (`show_reference`), ask clarifying questions
(`rueckfrage`) and present several concepts to choose from (`entwuerfe_vorstellen`). All other tools (file
access, shell, web) are disabled for Claude.

Usage is billed through a **Claude subscription**: the app deliberately does not pass on an
`ANTHROPIC_API_KEY`. Instead it uses a subscription token created with `claude setup-token` (or the local
Claude Code login). All users of an installation share the quota of that subscription.

ModelForge uses Claude Opus 5.6 by default. Two optional settings in `.env` change that: `CLAUDE_MODEL` picks another
model (for example `claude-sonnet-5-6`, which uses less of your quota), and `CLAUDE_EFFORT` sets how thoroughly Claude
works (`low`, `medium`, `high`, `xhigh` or `max`; default `high`). Higher levels are slower and use more of your quota.

## Quick start on a PC

Requirements: Node.js ≥ 22 and Claude Code (for `claude setup-token`).

```sh
npm install
cp .env.example .env          # DB_TYPE=sqlite is enough to try it out
claude setup-token            # put the token in .env as CLAUDE_CODE_OAUTH_TOKEN
npm run build
npm start                     # → http://localhost:8780
```

You create the first user when you open the app for the first time. For development with hot reload, use
`npm run dev` (the UI is then at http://localhost:5173).

Never commit your `.env` file: it contains your Claude token. It is already listed in `.gitignore`.

You can add your own buttons at the top right of the app, for example a link to your own start page: put the HTML in
`instance/toolbar.html`. `{host}` in it becomes the host name the app was opened under. The folder is git-ignored, so it
stays on your machine.

Installation on a Synology NAS: **[deploy/DEPLOY.md](deploy/DEPLOY.md)** (in German).

## On a Mac

What you need depends on what you want to do:

| Goal | What must be installed |
|---|---|
| Use the app while the server runs on a NAS/PC | nothing, just a browser |
| Run the app on the Mac itself | Node.js 22, Claude Code |
| Only open an exported `.scad` file | OpenSCAD (development snapshot), DejaVu fonts |

### Using the app in the browser

If the server is already running on the NAS or a PC, simply open `http://<server-address>:8780` on the Mac in
a current version of Safari, Chrome or Firefox. OpenSCAD runs in the browser as WebAssembly, so there is
nothing to install. The server must be running with `HOST=0.0.0.0` (the default).

### Running the app on the Mac

1. Install **Homebrew** if you don't have it yet, see <https://brew.sh>:
   ```sh
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
   ```
2. Install **Node.js 22** and **Claude Code**:
   ```sh
   brew install node@22
   brew link --overwrite node@22    # makes `node` and `npm` available in the terminal
   node -v                          # must show v22.x or newer
   npm install -g @anthropic-ai/claude-code
   ```
   Alternatively, use the Node.js installer from <https://nodejs.org> (LTS version).
3. **Get the project** by copying the folder to the Mac or with `git clone`. Do **not** copy `node_modules/`
   and `dist/` over from Windows: some packages contain platform-specific binaries and must be installed
   again on the Mac.
4. **Set up and start** (in the project folder):
   ```sh
   npm install
   cp .env.example .env          # leave DB_TYPE=sqlite
   claude setup-token            # put the token in .env as CLAUDE_CODE_OAUTH_TOKEN
   npm run build
   npm start                     # → http://localhost:8780
   ```
   On a Mac, make sure to put the token in `.env`: Claude Code stores its normal login in the keychain there,
   which the app's startup check cannot see. Without a token it reports that no Claude login was found
   ("Kein Claude-Login gefunden").
5. On first start, macOS may ask whether `node` may accept incoming connections. Choose **Allow** if other
   devices on your home network should be able to use the app; otherwise decline and set `HOST=127.0.0.1` in
   `.env`.

### OpenSCAD only: opening models directly on the Mac

With **SCAD** (code only) or **parts as ZIP** ("Teile als ZIP": code, one STL per part and any files embedded
via `import()`), every model can also be opened and edited in desktop OpenSCAD without the app.

1. Install the **OpenSCAD development snapshot**, *not* the old 2021.01 release: the app renders with the
   Manifold backend, which is only available in the snapshots, and 2021.01 runs on Apple silicon Macs only
   through Rosetta.
   ```sh
   brew install --cask openscad@snapshot
   ```
   Or download it from <https://openscad.org/downloads.html#snapshots> and drag it to *Applications*.
   If macOS says on first launch that the app cannot be verified, go to
   *System Settings → Privacy & Security* and click **Open Anyway**.
2. **Enable Manifold**: under *OpenSCAD → Preferences → Advanced*, set *Backend* to **Manifold**. Without
   Manifold, OpenSCAD can take many times longer to render the same models.
3. **Fonts** (only needed if the model uses `text()`):
   ```sh
   brew install --cask font-dejavu
   ```
   If the model uses one of the other bundled fonts (see [web/src/assets/fonts/](web/src/assets/fonts/)) or a
   font you uploaded to the app, install that on the Mac too (double-click the `.ttf`/`.otf` → *Install*).
   If a font is missing, OpenSCAD substitutes another one with only a warning in the console, so the text
   looks different and has different dimensions.
4. **Open the file**: for models that use `import()`, extract the ZIP and open the `.scad` file from the
   extracted folder so that the STL/3MF files are next to it.
5. **Sliders**: *Window → Customizer* shows the same parameters as the app. For multicolor models, `part`
   selects which part is rendered (`all` = everything).
6. **Render and export**: press **F6** (or *Design → Render*), then *File → Export → STL/3MF*. For multicolor
   3MF files with separate parts, exporting from the app is more convenient, because OpenSCAD only exports the
   currently selected part.

## Conventions in the OpenSCAD code

Claude follows these rules (see [server/prompt.ts](server/prompt.ts)), and the same applies to code you write
yourself. Claude names parameters in the user's language (German in this example):

```openscad
/* [Abmessungen] */             ← slider group ("dimensions")
// Außenbreite in mm            ← slider description ("outer width in mm")
breite = 80; // [20:1:200]      ← range min:step:max
// Form
form = "rund"; // [rund, eckig] ← list of options ("round, angular")

/* [Teile] */                   ← only for multicolor / multi-part models
part = "all"; // [all, koerper:Körper #2B2B2B, schrift:Schrift #F5F5F5]

/* [Hidden] */                  ← no sliders
$fa = 2; $fs = 0.4;
```

- The model sits on z = 0, centered on the origin in X/Y; units are mm.
- With `part`, the app renders each part individually (`-D part="…"`), colors it in the preview and
  builds a 3MF with separate parts from it.
- Append `@object` to a part's label (e.g. `deckel:Deckel #2B2B2B @deckel`) to assign it to a separate print object.
- Fonts: DejaVu Sans (regular, Bold, Oblique, Condensed Bold), DejaVu Serif (regular, Bold) and
  DejaVu Sans Mono, a selection of Google Fonts, Noto Emoji for motifs, and any fonts you upload.
  The licenses of the bundled fonts permit commercial use.
- No external libraries (BOSL2, MCAD); `import()` only for uploaded files.

## Project structure

```
server/          Node/Fastify backend
  agent.ts       Claude Agent SDK, Claude's tools, live events (SSE), render relay
  prompt.ts      system prompt (printing rules, conventions, licensing rule)
  projects.ts    projects, versions, file storage, exports
  auth.ts, db.ts sign-in/sessions, database (SQLite or MariaDB)
web/src/         React UI
  openscad/      WASM worker, customizer parser, check images, export (3MF/STL/ZIP in the browser)
  components/    library, project view, viewer, chat, sliders, code, versions, tool pages
  tools/         tools (name sign, 3D name, sorting tray, Gridfinity, lithophane, occasion motifs,
                 lantern, light sign, text illusion, card game insert): code generators, lithophane mesh
deploy/          NAS start script, database setup, installation guide
```

Files for each project are stored as `DATA_DIR/projekte/<no>-<title>/v001.scad|.stl|.png|-<part>.stl`;
exported 3MF files are saved there as well.

## License

ModelForge is released under the [MIT License](LICENSE). Third-party components keep their own licenses:

- OpenSCAD (the WebAssembly build from `openscad-wasm-prebuilt`) is licensed under GPL-2.0 and runs as a
  standalone program in the browser. The models you create with it belong to you.
- The bundled fonts in `web/src/assets/fonts/` are licensed under the SIL Open Font License 1.1, see
  [web/public/schriften-lizenzen.txt](web/public/schriften-lizenzen.txt).
- Claude is instructed to create only original designs and not to reproduce protected brands, characters or
  logos. Checking for third-party rights before selling a model nevertheless remains your responsibility.
