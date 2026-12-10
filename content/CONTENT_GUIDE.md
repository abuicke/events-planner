# Coastal City Dispatch — Content Authoring Guide

Welcome! This game is **100% data-driven**. Every character, portrait, map location, and branching conversation lives inside `content/`. You never need to edit HTML, CSS, or JavaScript in `engine/`.

---

## Quick Checklist: Adding New Content

1. **Add or edit characters** in `content/characters/characters.json` (and optionally drop `48×48` pixel-art `.png` portraits into `content/characters/portraits/`).
2. **Find map coordinates in 2 seconds** by pressing **`D`** in the game, clicking **`PIN PICKER: ON`**, and clicking anywhere on the map to copy `"x": ###, "y": ###`.
3. **Create a new story JSON file** inside `content/stories/` (for example, `content/stories/04_lighthouse_fog.json`).
4. **Register your story filename** in `content/manifest.json` under `"stories"`.
5. **Reload the browser!** The built-in validator checks your JSON on startup and warns you with exact node names if there is a typo.

---

## 1. Adding a New Character (`content/characters/characters.json`)

Open `content/characters/characters.json` and add a new key (this key is the `speaker` ID you will use in story nodes):

```json
{
  "lighthouse_keeper": {
    "name": "SGT. JOAN MERCER",
    "role": "COAST GUARD POINT",
    "portrait": "content/characters/portraits/mercer.png",
    "voicePitch": 240,
    "avatarSeed": {
      "skin": "#d8a47f",
      "hair": "#3c2a20",
      "shirt": "#274e78",
      "accessory": "cap"
    }
  }
}
```

### Custom Portraits vs. Automatic Pixel Portraits
- **No portrait image yet?** Leave `"portrait": ""` (or omit `"portrait"`). The handheld LCD automatically draws an animated 8-bit portrait (with blinking eyes and talking mouth) from `"avatarSeed"`.
- **Supported `avatarSeed.accessory` styles:** `"cap"`, `"hardhat"`, `"glasses"`, `"headset"`, or `"none"`.
- **Adding custom pixel art:** Drop a square `.png` or `.svg` (recommended `48×48` or `64×64` pixels) into `content/characters/portraits/` and set `"portrait"` to its relative path.
- **`voicePitch`:** Frequency in Hz for the character's retro typewriter voice blips (`140` = deep bass, `220` = mid, `320` = bright/high).

---

## 2. Finding Map Coordinates with Pin Picker

All map pins use a resolution-independent **`0` to `1000`** coordinate grid on both X and Y axes.

1. Open the game in your browser and press **`D`** (or add `?debug=1` to the URL) to open the **Creator Debug** panel.
2. Click **`PIN PICKER: OFF`** so it turns green (**`PIN PICKER: ON (CLICK MAP)`**).
3. Move your cursor to any bridge, pier, building, or beach and click.
4. The exact JSON snippet (e.g., `"x": 423, "y": 485`) is **copied directly to your clipboard**—paste it straight into `"mapPin"`!

---

## 3. Creating a New Story (`content/stories/<your_story>.json`)

Copy-paste this template into a new file such as `content/stories/04_lighthouse_fog.json`:

```json
{
  "id": "lighthouse_fog",
  "title": "Foghorn Signal off Cliff Point",
  "leadSummary": "Short active-lead blurb shown inside the Case Log terminal while unlocked.",
  "trigger": {
    "type": "pin",
    "delaySeconds": 2,
    "requiresFlags": ["grid_saved_clean"],
    "forbidsFlags": []
  },
  "mapPin": {
    "x": 275,
    "y": 95,
    "label": "NORTH CLIFF",
    "color": "#ff6b6b"
  },
  "startNode": "intro",
  "nodes": {
    "intro": {
      "status": "INCOMING CALL",
      "speaker": "harbor_master",
      "text": "We spotted signal flares off the northwest cliffs. Ready to copy coordinates?",
      "buttonA": {
        "label": "ANSWER",
        "next": "choice_node"
      },
      "buttonB": {
        "label": "HOLD",
        "action": "hangUp"
      }
    },
    "choice_node": {
      "status": "CONNECTED",
      "speaker": "harbor_master",
      "text": "Send the cutter straight in, or sweep the cove with searchlights first?",
      "buttonA": {
        "label": "SEND CUTTER",
        "next": "ending_a",
        "setFlags": ["cutter_dispatched"],
        "addStats": { "trust": 1 }
      },
      "buttonB": {
        "label": "SWEEP COVE",
        "next": "ending_b",
        "setFlags": ["cove_lit"],
        "addStats": { "intel": 1 }
      }
    },
    "ending_a": {
      "status": "TRANSMISSION END",
      "speaker": "harbor_master",
      "text": "Cutter recovered a drifting weather buoy before it struck the rocks. Nice call.",
      "completeStory": true,
      "logEntry": "Dispatched Coast Guard cutter to North Cliff and secured a drifting buoy.",
      "buttonA": { "label": "CLOSE", "next": null },
      "buttonB": { "label": "LOG", "action": "openLog" }
    },
    "ending_b": {
      "status": "TRANSMISSION END",
      "speaker": "harbor_master",
      "text": "Searchlights spotted the drifting buoy cleanly from shore. Harbor tug is towing it in.",
      "completeStory": true,
      "logEntry": "Used cliff searchlights to locate a stray buoy for harbor tug recovery.",
      "buttonA": { "label": "CLOSE", "next": null },
      "buttonB": { "label": "LOG", "action": "openLog" }
    }
  }
}
```

Then add `"content/stories/04_lighthouse_fog.json"` to the `"stories"` list in `content/manifest.json`!

---

## 4. Advanced Branching & Dynamic Reactivity

### Trigger Types
- `"type": "auto"`: Automatically rings the handheld `delaySeconds` after all `requiresFlags` become true (and also shows its `mapPin` if provided).
- `"type": "pin"`: Spawns an animated pulsing map pin when `requiresFlags` become true; starts when the player clicks the pin.

### Linear Multi-Page Dialogue
- Put `"next": "next_node_id"` directly on a node (without `buttonA` / `buttonB`) and the handheld automatically assigns Button A to **`NEXT`** and Button B to **`HANG UP`**.
- Or pass an array of strings to `"text": ["Page one...", "Page two..."]` to paginate within a single node!

### Reacting to Earlier Flags (`conditionalText`, `conditionalNext`, and Conditional Buttons)
- **Dynamic Dialogue Text:**
  ```json
  "conditionalText": [
    { "ifFlags": ["patrol_sent"], "text": "Your harbor patrol arrived right on schedule!" }
  ],
  "text": "Default line if patrol_sent is not active."
  ```
- **Dynamic Next-Node Routing (on a node or button):**
  ```json
  "conditionalNext": [
    { "ifFlags": ["bridge_locked"], "next": "locked_branch" }
  ],
  "next": "default_branch"
  ```
- **Conditional Choice Buttons with Automatic Fallback:**
  ```json
  "buttonA": {
    "label": "SPECIAL OVERRIDE",
    "requiresFlags": ["convoy_tracked"],
    "next": "secret_ending",
    "fallback": {
      "label": "STANDARD CUT",
      "next": "normal_ending"
    }
  }
  ```

---

## 5. Custom Map Artwork Override (`content/world.json`)

Want to replace the built-in procedural isometric coastal city with your own hand-drawn pixel-art PNG?
1. Drop your image into `content/` (e.g., `content/my_city_map.png`).
2. Set `"backgroundImage": "content/my_city_map.png"` inside `content/world.json`.
3. All `0–1000` map pins, hover tooltips, audio, and handheld calls continue working automatically!
