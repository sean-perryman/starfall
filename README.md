# Starfall

A small **canvas arcade game** in plain HTML, CSS, and JavaScript—collect stars, dodge rocks, grab pickups, and rack up a score. Procedural **Web Audio** gives you chiptune-style music and SFX (toggle with **M**).

## Run it

No install or build. Open `index.html` in a browser, or serve the folder locally:

```bash
npx --yes serve .
```

Then visit the URL it prints (often `http://localhost:3000`).

## Controls

| Input | Action |
|--------|--------|
| **←** **→** | Move |
| **Space** | Shoot (while you have the gun pickup) |
| **M** | Mute / unmute sound |

**Pickups:** cyan = speed boost · purple = temporary gun (shoot falling rocks).

## Files

| File | Role |
|------|------|
| `index.html` | Page shell, HUD, overlay |
| `game.js` | Game loop, physics, audio |
| `styles.css` | Layout and look |

---

*Demo title in-page: “Starfall — Cursor demo game.”*
