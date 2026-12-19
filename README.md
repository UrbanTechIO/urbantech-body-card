# UrbanTech Body Card

[![hacs](https://img.shields.io/badge/HACS-Custom-orange.svg)](https://hacs.xyz)

An anatomical 3D Lovelace card for the [bodymiscale](https://github.com/dckiller51/bodymiscale) integration. A
semi-transparent body (male or female, following the profile) sits in the middle, with your ten body-composition values
around it. Hover or tap a value and the card shows the related anatomy, explains the value under the body and greys out
the other tiles.

| Desktop | Phone |
|---|---|
| ![Desktop](img/desktop.png) | ![Phone](img/phone.png) |

## Features
- Ten values around the body: weight, BMI, body water, body fat, visceral fat, metabolic age, protein, basal metabolism,
  muscle mass and bone mass, plus body score and body type in the header.
- Tap or hover a value to see the matching organs, bones or muscles, an explanation, and where you sit between the
  healthy ranges. Ranges take your age and gender into account (the bodymiscale fat table, muscle bands by height,
  BMI and water adjustments from 65, and BMR against Mifflin-St Jeor).
- The body reflects your numbers: fullness follows BMI and body fat, subcutaneous fat gathers at the belly and hips,
  visceral fat sits inside the abdomen, and BMI and weight colour the body as a gradient from healthy to unhealthy.
- Male and female bodies, chosen from the profile gender.
- A tile whose value changed shows an arrow and the previous value in its top-right corner (▲ up, ▼ down), read from the sensor's history in Home Assistant. Green means better, yellow means worse, and red means worse while the condition itself is bad. Unchanged values show nothing. It shows the last value that was different, because Home Assistant only records changes.
- Click a tile and use the History button in the panel below the body to open Home Assistant's own history dialog for that sensor.
- Tiles stay fixed in place; only the body moves and zooms.
- Summary strip under the body: one bar segment per metric and chips for the values to watch.
- Supports Home Assistant grid sizing and the visual editor (no YAML needed).
- Gentle on phones: rendering stops completely when nothing moves, the figure sways only for 30 seconds after you touch
  it, and the pixel ratio adapts.

## Requirements
- Home Assistant with the [bodymiscale](https://github.com/dckiller51/bodymiscale) integration (a profile such as `bodymiscale.rami`).
- A browser with WebGL (every current phone and desktop browser).

## Installation

### HACS (recommended)
1. HACS > three-dot menu > **Custom repositories**.
2. Add `https://github.com/UrbanTechIO/urbantech-body-card` with type **Dashboard** (Lovelace).
3. Install **UrbanTech Body Card** and reload the browser (hard refresh).

### Manual
1. Download `urbantech-body-card.zip` from the latest [release](../../releases) and unzip it into
   `/config/www/urbantech-body-card/`. The folder must contain `urbantech-body-card.js`, `body-model.bin` and
   `body-model-f.bin` side by side.
2. **Settings > Dashboards > Resources** > add `/local/urbantech-body-card/urbantech-body-card.js` as a
   *JavaScript module*.
3. Hard-refresh the browser.

## Usage
Add the card from the card picker (**UrbanTech Body Card**) and fill in the form, or use YAML:

```yaml
type: custom:urbantech-body-card
entity: bodymiscale.rami      # sensors are looked up as sensor.rami_<key>
name: Rami
height: 178                   # optional, default: read from the entity
gender: male                  # optional, default: read from the entity
age: 36                       # optional, default: read from the entity (bodymiscale birthday)
idle_motion: auto             # auto | always | off
# optional per-metric override:
# entities:
#   weight: sensor.my_weight
```

Keys for `entities`: `weight`, `bmi`, `water`, `body_fat`, `visceral_fat`, `metabolic_age`, `protein`,
`basal_metabolism`, `muscle_mass`, `bone_mass`, `body_score`, `body_type`.

`idle_motion`: `auto` (default) sways the figure for 30 seconds after you interact and then rests, `always` keeps it
moving, `off` never sways.

## Notes and limits
- The female body uses the Human Reference Atlas female set (skin, organs, spine, pelvis, leg bones). Ribs, skull,
  torso muscles and the arm and hand bones are fitted from the male set. Most limb muscles are not available for the
  female body, and her arms are held slightly out.
- The male set has no lungs or liver.
- This card shows information for general interest. It is not a medical device or medical advice.

## Building from source
```bash
npm install
npm run build        # writes dist/urbantech-body-card.js
```
The two `.bin` model files are built by `tools/build-model.mjs` (male) and `tools/build-female.mjs` (female). They need
the original mesh data, which is not stored here: set `BP3D_DIR` and `HRA_FEMALE_DIR` to the folders that contain the
`atlas*.json` and chunk files.

## Credits and licenses
- Card code: [MIT](LICENSE).
- 3D anatomy data (`dist/body-model*.bin`): CC BY 4.0, from BodyParts3D (The Database Center for Life Science) and the
  Human Reference Atlas female organ set (Browne and Schlehlein, HuBMAP, 2023). Details in [NOTICE.md](NOTICE.md).
- Built with [three.js](https://threejs.org) (MIT).
