# Retro 8-Bit Coastal City Dispatch

A complete, zero-build, data-driven HTML5 pixel-art dispatch adventure inspired by classic 8-bit and 16-bit isometric tactical games. Monitor an animated coastal city map, answer incoming transmissions on a retro lime-green handheld communicator, dispatch municipal units, and unlock branching investigations.

---

## Features

- **Zero Build Step:** Pure vanilla HTML5, CSS3 (with embedded 8-bit bitmap font), Canvas pixel-art rendering, Web Audio chiptune synth, and ES6 Modules.
- **Strict Engine / Content Separation:**
  - `engine/` contains all rendering, UI, state persistence, validation, and audio synthesis—with **zero** hardcoded characters or dialogue.
  - `content/` holds JSON files and optional `.png` portraits. Add characters, pins, custom map art, and branching stories solely by editing/adding files in `content/`.
- **Procedural Isometric Coastal City + Custom Map Override:** Crisp pixel-art bay, animated water & surf, moving cargo ships, street vehicles, smokestacks, downtown skyscrapers, and four bridges—with instant override via `backgroundImage` in `content/world.json`.
- **Tactile 8-Bit Handheld Communicator:** Lime-green pixel-dithered shell, flashing antenna on incoming calls, monochrome green scanline LCD, animated waveform, custom PNG + procedural `avatarSeed` portraits, and two angled red hardware buttons.
- **Built-In Authoring Tools:** Startup JSON schema validator (`engine/validator.js`) and Creator Debug Mode (`?debug=1` or press **`D`**) with live flag toggles, story jump buttons, and one-click Map Coordinate Pin Picker.

---

## Running Locally

Because ES Modules and `fetch()` require HTTP rather than `file://`, run any lightweight static server from this folder:

### Option 1: Python 3 (built into macOS / Linux / Windows Python)
```bash
python3 -m http.server 8000
```
Then open **http://localhost:8000** in your browser.

### Option 2: Node.js (`npx serve`)
```bash
npx serve -l 8000 .
```
Then open **http://localhost:8000** in your browser.

---

## Controls & Shortcuts

| Input | Action |
| --- | --- |
| **Top Red Button** or `1` / `A` / `Enter` | Handheld **Button A** (Answer, Confirm Choice A, Next Page) |
| **Bottom Red Button** or `2` / `B` / `Esc` | Handheld **Button B** (Ignore, Choice B, Hang Up, Close Modal) |
| `Space` (or click LCD text) | Fast-forward typewriter text |
| **Click Map Pin** | Start or inspect active coastal lead |
| `L` | Open **Case Log** terminal modal |
| `M` | Mute / Unmute 8-bit Web Audio synth |
| `D` (or `?debug=1` in URL) | Toggle **Creator Debug Inspector & Map Pin Picker** |

---

## Publishing & Sharing (itch.io, Netlify Drop, GitHub Pages)

### 1. Upload to itch.io
1. Zip the contents of this project folder so `index.html` sits at the root of the `.zip` archive:
   ```bash
   zip -r coastal-city-dispatch.zip index.html styles.css README.md engine/ content/
   ```
2. On [itch.io](https://itch.io), click **Create new project** and set **Kind of project** to **HTML**.
3. Upload `coastal-city-dispatch.zip` and check **"This file will be played in the browser"**.
4. Under **Embed options**, set viewport dimensions to **`1280` × `720`** and enable **Fullscreen button** and **Mobile friendly**.
5. Click **Save & view page**!

### 2. Instant Hosting with Netlify Drop
1. Open [app.netlify.com/drop](https://app.netlify.com/drop).
2. Drag and drop this entire project folder onto the browser dropzone.
3. Netlify publishes a live HTTPS link in seconds—no build command required.

### 3. GitHub Pages
1. Push this folder to a GitHub repository.
2. Go to **Settings → Pages → Build and deployment**, select **Deploy from a branch** (`main`, `/ (root)`), and save.

---

## Adding Your Own Stories & Characters

See **[content/CONTENT_GUIDE.md](./content/CONTENT_GUIDE.md)** for step-by-step instructions and copy-paste JSON templates!
